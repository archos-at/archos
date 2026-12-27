import 'server-only'
import { BadRequestError, ConflictError, NotFoundError, PayloadTooLargeError, UnprocessableError } from '@/lib/api/errors'
import { offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import { declaredContentLength, readBoundedBody } from '@/lib/api/bounded-body'
import type { AuthorizedSession } from '@/lib/auth/types'
import { authorize, can } from '@/lib/authz/decide'
import { ORG_PERMISSIONS, PROJECT_PERMISSIONS } from '@/lib/authz/permissions'
import type { DesignSystemRow } from '@/lib/db/schema/design-systems'
import { changedDesign } from '@/shared/design-systems/changed-design'
import {
  DESIGN_FILE,
  README_FILE,
  compileDesignSystem,
  filesInUse,
  isSourcePath,
  type CompiledScope,
  type CompileOutcome,
  type DesignJson,
  type DesignSource,
} from './compile'
import {
  DESIGN_SYSTEM_FILE_MAX_BYTES,
  DESIGN_SYSTEM_MAX_BYTES,
  PLATFORM_DEFAULT_ID,
  type DesignSystemCheckInput,
  type DesignSystemCreateInput,
  type DesignSystemListQuery,
  type DesignSystemUpdateInput,
  type TakenFile,
  type ProjectDesignSystemSetInput,
} from './design-system-wire'
import { localRevision, localised, type LocalisedDesignSystem } from './folder'
import { takenFiles } from './import/service'
import {
  deleteDesignSystemRow,
  findDesignSystemRow,
  findScopedDesignSystemRow,
  insertDesignSystem,
  listDesignSystemRows,
  updateDesignSystem,
  type DesignSystemWrite,
} from './repository'
import { ownLook } from './own-look'
import { organizationLocale, platformDesignSystem } from './resolve'
import { folderOfSource, isStoredId, storedSystem } from './stored'
import { withBundledTypefaces } from './typefaces'

export interface DesignSystemListEntry {
  readonly id: string
  readonly name: string
  readonly scope: string
  readonly projectId: string | null
  readonly revision: string
  readonly updatedAt: string | null
}

export interface SavedDesignSystem extends DesignSystemListEntry {
  readonly lifted: unknown[]
  readonly unusedFiles: string[]
}

const NOT_FOUND = 'No design system of this office has this id; design-system-get `view: list` names them.'

function isProjectRow(row: DesignSystemRow): row is DesignSystemRow & { projectId: string } {
  return row.scope === 'project' && row.projectId !== null
}

async function requireManage(session: AuthorizedSession, projectId: string | null): Promise<void> {
  if (projectId) await authorize(session, PROJECT_PERMISSIONS.manage, { type: 'project', id: projectId })
  else await authorize(session, ORG_PERMISSIONS.designSystemsManage)
}

async function readableRow(session: AuthorizedSession, id: string): Promise<DesignSystemRow> {
  const row = isStoredId(id) ? await findDesignSystemRow(session.organizationId, id) : null
  if (!row) throw new NotFoundError(NOT_FOUND)
  if (isProjectRow(row)) await authorize(session, PROJECT_PERMISSIONS.view, { type: 'project', id: row.projectId })
  return row
}

async function managedRow(session: AuthorizedSession, id: string): Promise<DesignSystemRow> {
  const row = await readableRow(session, id)
  await requireManage(session, row.projectId)
  return row
}

function totalBytes(source: DesignSource): number {
  const files = [...source.files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0)
  return files + Buffer.byteLength(JSON.stringify(source.design)) + Buffer.byteLength(source.readme)
}

async function compiled(source: DesignSource, scope: CompiledScope): Promise<CompileOutcome> {
  if (totalBytes(source) > DESIGN_SYSTEM_MAX_BYTES) {
    return { ok: false, problems: [`the design system holds more than ${DESIGN_SYSTEM_MAX_BYTES} bytes; remove a file`] }
  }
  return compileDesignSystem(source, scope, await platformDesignSystem())
}

async function accepted(source: DesignSource, scope: CompiledScope): Promise<Extract<CompileOutcome, { ok: true }>> {
  const outcome = await compiled(source, scope)
  if (!outcome.ok) {
    throw new UnprocessableError('The compiler refuses this design system; nothing was saved.', { problems: outcome.problems })
  }
  return outcome
}

async function baseSource(session: AuthorizedSession, from: string): Promise<DesignSource> {
  if (from === PLATFORM_DEFAULT_ID) {
    const folder = await platformDesignSystem()
    const text = (path: string) => Buffer.from(folder.files.get(path) ?? new Uint8Array()).toString('utf8')
    const files = new Map([...folder.files].filter(([path]) => isSourcePath(path)))
    return { design: JSON.parse(text(DESIGN_FILE)) as DesignJson, readme: text(README_FILE), files }
  }
  const { row, source } = await storedSystem(await readableRow(session, from))
  return { design: row.design as DesignJson, readme: row.readme, files: source }
}

async function takenBy(session: AuthorizedSession, taken: readonly TakenFile[] | undefined): Promise<Map<string, Uint8Array>> {
  return taken ? takenFiles(session, taken) : new Map()
}

async function draftSource(session: AuthorizedSession, input: Omit<DesignSystemCreateInput, 'projectId'>): Promise<DesignSource> {
  const base = await baseSource(session, input.from ?? PLATFORM_DEFAULT_ID)
  const design = { ...(input.design ? changedDesign(base.design, input.design) : base.design), ...(input.name ? { name: input.name } : {}) }
  const files = new Map([...base.files, ...(await takenBy(session, input.fromDocuments))])
  return withBundledTypefaces(await ownLook({ design, readme: input.readme ?? base.readme, files }), base.design)
}

function unusedFiles(source: DesignSource): string[] {
  const used = filesInUse(source.design, source.files)
  return [...source.files.keys()].filter((path) => !used.has(path))
}

async function savedView(row: DesignSystemRow, source: DesignSource, lifted: unknown[]): Promise<{ designSystem: SavedDesignSystem }> {
  const entry = listEntry(row, await organizationLocale(row.organizationId))
  return { designSystem: { ...entry, lifted, unusedFiles: unusedFiles(source) } }
}

function listEntry(row: DesignSystemRow, locale: string): DesignSystemListEntry {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    projectId: row.projectId,
    revision: localRevision(row.revision, row.scope, locale),
    updatedAt: new Date(row.updatedAt).toISOString(),
  }
}

function nameOf(design: DesignJson): string {
  return typeof design.name === 'string' && design.name.trim() !== '' ? design.name.trim().slice(0, 120) : 'Design system'
}

function writeOf(source: DesignSource, outcome: Extract<CompileOutcome, { ok: true }>, removed: string[] = []): DesignSystemWrite {
  return { source: source.files, removedSource: removed, compiled: outcome.compiled.files }
}

export async function listDesignSystems(
  session: AuthorizedSession,
  query: DesignSystemListQuery,
): Promise<{ designSystems: DesignSystemListEntry[]; nextCursor: string | null }> {
  const locale = await organizationLocale(session.organizationId)
  const brand = await platformDesignSystem()
  const rows = await listDesignSystemRows(session.organizationId)
  const visible: DesignSystemRow[] = []
  for (const row of rows) {
    if (!isProjectRow(row) || (await can(session, PROJECT_PERMISSIONS.view, { type: 'project', id: row.projectId }))) visible.push(row)
  }
  const platform: DesignSystemListEntry = {
    id: PLATFORM_DEFAULT_ID,
    name: brand.manifest.name,
    scope: 'platform',
    projectId: null,
    revision: localRevision(brand.manifest.revision, 'platform', locale),
    updatedAt: null,
  }
  const { rows: page, nextCursor } = pageOfList([...visible.map((row) => listEntry(row, locale)), platform], offsetPageOf(query))
  return { designSystems: page, nextCursor }
}

export async function checkDesignSystem(
  session: AuthorizedSession,
  input: DesignSystemCheckInput,
): Promise<{ accepted: boolean; problems: string[]; lifted: unknown[] }> {
  const outcome = await compiled(await draftSource(session, input), 'organization')
  return outcome.ok ? { accepted: true, problems: [], lifted: outcome.lifted } : { accepted: false, problems: outcome.problems, lifted: [] }
}

/** An unsaved draft as a run would mount it once saved; refused as a save would refuse it. */
export async function draftDesignSystem(session: AuthorizedSession, input: DesignSystemCheckInput): Promise<LocalisedDesignSystem> {
  const source = await draftSource(session, input)
  const outcome = await accepted(source, 'organization')
  return localised(folderOfSource('draft', source, outcome.compiled.files, null), await organizationLocale(session.organizationId))
}

export async function createDesignSystem(
  session: AuthorizedSession,
  input: DesignSystemCreateInput,
): Promise<{ designSystem: SavedDesignSystem }> {
  const projectId = input.projectId ?? null
  await requireManage(session, projectId)
  const source = await draftSource(session, input)
  const { design } = source
  const scope: CompiledScope = projectId ? 'project' : 'organization'
  const outcome = await accepted(source, scope)
  const row = await insertDesignSystem(
    session.organizationId,
    { scope, projectId, name: nameOf(design), revision: outcome.compiled.revision, design, readme: source.readme, createdBy: session.userId, updatedBy: session.userId },
    writeOf(source, outcome),
  )
  return savedView(row, source, outcome.lifted)
}

async function recompile(
  session: AuthorizedSession,
  row: DesignSystemRow,
  source: DesignSource,
  write: (outcome: Extract<CompileOutcome, { ok: true }>) => DesignSystemWrite,
): Promise<{ designSystem: SavedDesignSystem }> {
  const outcome = await accepted(source, row.scope)
  const saved = await updateDesignSystem(
    session.organizationId,
    row.id,
    row.revision,
    { name: nameOf(source.design), revision: outcome.compiled.revision, design: source.design, readme: source.readme, updatedBy: session.userId },
    write(outcome),
  )
  return savedView(saved, source, outcome.lifted)
}

async function requireUnchanged(row: DesignSystemRow, read: string | undefined): Promise<void> {
  if (read === undefined || read === localRevision(row.revision, row.scope, await organizationLocale(row.organizationId))) return
  throw new ConflictError('Somebody changed this design system after you read it; nothing was saved. Read it again with design-system-get `view: one` and repeat your change on that.')
}

export async function updateDesignSystemById(
  session: AuthorizedSession,
  id: string,
  input: DesignSystemUpdateInput,
): Promise<{ designSystem: SavedDesignSystem }> {
  const { row, source } = await storedSystem(await managedRow(session, id))
  await requireUnchanged(row, input.revision)
  const taken = await takenBy(session, input.fromDocuments)
  const before = row.design as DesignJson
  const changed = await ownLook({
    design: input.design ? changedDesign(before, input.design) : before,
    readme: input.readme ?? row.readme,
    files: new Map([...source, ...taken]),
  })
  const next = await withBundledTypefaces(changed, before)
  const added = new Map([...next.files].filter(([path, bytes]) => source.get(path) !== bytes))
  return recompile(session, row, next, (outcome) => ({ source: added, compiled: outcome.compiled.files }))
}

function sourcePathOf(path: string): string {
  if (!isSourcePath(path)) {
    throw new BadRequestError('A file goes under fonts/ (.ttf, .otf, .txt, .md), assets/ (.svg) or templates/ (.dotx, .potx, .xltx).')
  }
  return path
}

export async function putDesignSystemFile(
  session: AuthorizedSession,
  id: string,
  path: string,
  request: Request,
): Promise<{ designSystem: SavedDesignSystem }> {
  const filePath = sourcePathOf(path)
  const { row, source } = await storedSystem(await managedRow(session, id))
  const length = declaredContentLength(request)
  if (length > DESIGN_SYSTEM_FILE_MAX_BYTES) throw new PayloadTooLargeError(DESIGN_SYSTEM_FILE_MAX_BYTES)
  const bytes = await readBoundedBody(request, { expectedLength: length, maxBytes: DESIGN_SYSTEM_FILE_MAX_BYTES })
  const files = new Map([...source, [filePath, bytes]])
  const next = { design: row.design as DesignJson, readme: row.readme, files }
  return recompile(session, row, next, (outcome) => ({ source: new Map([[filePath, bytes]]), compiled: outcome.compiled.files }))
}

export async function deleteDesignSystemFile(
  session: AuthorizedSession,
  id: string,
  path: string,
): Promise<{ designSystem: SavedDesignSystem }> {
  const filePath = sourcePathOf(path)
  const { row, source } = await storedSystem(await managedRow(session, id))
  if (!source.has(filePath)) throw new NotFoundError('This design system holds no file at that path; design-system-get `view: one` lists them.')
  const files = new Map([...source].filter(([held]) => held !== filePath))
  const next = { design: row.design as DesignJson, readme: row.readme, files }
  return recompile(session, row, next, (outcome) => ({ source: new Map(), removedSource: [filePath], compiled: outcome.compiled.files }))
}

export async function deleteDesignSystem(session: AuthorizedSession, id: string): Promise<{ deleted: true }> {
  const row = await managedRow(session, id)
  if (!(await deleteDesignSystemRow(session.organizationId, row.id))) throw new NotFoundError(NOT_FOUND)
  return { deleted: true }
}

export async function setProjectDesignSystem(
  session: AuthorizedSession,
  projectId: string,
  input: ProjectDesignSystemSetInput,
): Promise<{ designSystem: SavedDesignSystem | null }> {
  await requireManage(session, projectId)
  const own = await findScopedDesignSystemRow(session.organizationId, projectId)
  if (input.designSystemId === null) {
    if (own) await deleteDesignSystemRow(session.organizationId, own.id)
    return { designSystem: null }
  }
  if (own && own.id === input.designSystemId) {
    const { source } = await storedSystem(own)
    return savedView(own, { design: own.design as DesignJson, readme: own.readme, files: source }, [])
  }
  const source = await baseSource(session, input.designSystemId)
  const outcome = await accepted(source, 'project')
  const row = await insertDesignSystem(
    session.organizationId,
    {
      scope: 'project',
      projectId,
      name: nameOf(source.design),
      revision: outcome.compiled.revision,
      design: source.design,
      readme: source.readme,
      createdBy: session.userId,
      updatedBy: session.userId,
    },
    writeOf(source, outcome),
    own?.id ?? null,
  )
  return savedView(row, source, outcome.lifted)
}
