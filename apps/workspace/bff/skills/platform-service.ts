import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type {
  PlatformSkillAuditAction,
  PlatformSkillDelivery,
  PlatformSkillRow,
} from '@/lib/db/schema/platform-skills'
import * as repository from './platform-repository'
import * as categoryRepository from './skill-category-repository'
import { skillNameFamily } from './legacy-names'
import {
  SKILL_MD,
  decodeText,
  folderFromZip,
  folderRevision,
  folderToZip,
  parseSkillMd,
  serialiseSkillMd,
  textFile,
  validateSkillFolder,
  type SkillFolder,
  type SkillFolderFile,
  type SkillFrontmatter,
  type ValidSkillFolder,
} from './folder'
import type {
  CreateCategoryInput,
  CreatePlatformSkillInput,
  ImportPlatformSkillInput,
  PatchCategoryInput,
  PatchPlatformSkillInput,
  PutPlatformSkillFilesInput,
  SkillCategoryListItem,
} from './types'

export type PlatformSkillListItem = {
  id: string
  name: string
  description: string
  body: string
  metadata: Record<string, string>
  published: boolean
  delivery: PlatformSkillDelivery
  revision: string
  categoryId: string | null
  createdAt: Date
  updatedAt: Date
}

export type PlatformSkillFileItem = {
  path: string
  size: number
  sha256: string
  isText: boolean
  text?: string
  base64?: string
}

export type PlatformSkillDetail = PlatformSkillListItem & { files: PlatformSkillFileItem[] }

export type PlatformSkillActor = { userId: string; email: string | null }

export type PlatformSkillWriteOrigin = { viaAgent: boolean }

const CONSOLE: PlatformSkillWriteOrigin = { viaAgent: false }

function toListItem(row: PlatformSkillRow): PlatformSkillListItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    body: row.body,
    metadata: { ...row.metadata },
    published: row.published,
    delivery: row.delivery,
    revision: row.revision,
    categoryId: row.categoryId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function toCategoryListItem(row: {
  id: string
  name: string
  description: string | null
  slug: string | null
  sortOrder: number
}): SkillCategoryListItem {
  return { id: row.id, name: row.name, description: row.description, slug: row.slug, sortOrder: row.sortOrder, scope: 'platform' }
}

async function assertPlatformSkillCategory(categoryId: string | null | undefined): Promise<string | null> {
  if (categoryId === undefined || categoryId === null) return null
  const category = await categoryRepository.findPlatformSkillCategory(categoryId)
  if (!category) throw new NotFoundError('Skill category not found.')
  return category.id
}

async function assertNameIsFree(name: string, exceptId?: string): Promise<void> {
  for (const candidate of skillNameFamily(name)) {
    const existing = await repository.findPlatformSkillRowByName(candidate)
    if (existing && existing.id !== exceptId) {
      throw new ConflictError(`A platform skill named "${existing.name}" already exists.`)
    }
  }
}

function assertAgentMayDeliver(delivery: PlatformSkillDelivery | undefined, origin: PlatformSkillWriteOrigin): void {
  if (origin.viaAgent && delivery === 'always') {
    throw new ForbiddenError('Only a person in the platform console makes a skill `always`: it reaches every office at once.')
  }
}

function scriptsOf(files: readonly { path: string; sha256: string }[]): string {
  return files
    .filter(({ path }) => path.startsWith('scripts/'))
    .map(({ path, sha256 }) => `${path}:${sha256}`)
    .sort()
    .join('\n')
}

function assertAgentKeepsScripts(
  existing: PlatformSkillRow,
  before: readonly { path: string; sha256: string }[],
  after: readonly { path: string; sha256: string }[],
  origin: PlatformSkillWriteOrigin,
): void {
  if (!origin.viaAgent || !existing.published) return
  if (scriptsOf(before) !== scriptsOf(after)) {
    throw new ForbiddenError('Only a person in the platform console changes scripts/ of a published skill: they run in every office.')
  }
}

async function assertRename(existing: PlatformSkillRow, name: string): Promise<string | undefined> {
  if (name === existing.name) return undefined
  if (existing.published) {
    throw new ConflictError('A published skill keeps its name: offices, schedules and conversations refer to it. Withdraw it first.')
  }
  await assertNameIsFree(name, existing.id)
  return existing.name
}

function derivedColumns(valid: ValidSkillFolder) {
  return {
    name: valid.name,
    description: valid.description,
    metadata: { ...valid.metadata },
    body: valid.body,
    revision: valid.revision,
  }
}

function audit(
  action: PlatformSkillAuditAction,
  actor: PlatformSkillActor,
  state: { revision: string; delivery: PlatformSkillDelivery; published: boolean },
): repository.PlatformSkillAuditEntry {
  return { action, actor: actor.userId, actorEmail: actor.email, ...state }
}

function storedFolder(name: string, files: readonly repository.PlatformSkillFileContent[]): SkillFolder {
  return { name, files: files.map(({ path, content }) => ({ path, bytes: content })) }
}

function frontmatterOf(files: readonly SkillFolderFile[]): SkillFrontmatter | null {
  const skillMd = files.find(({ path }) => path === SKILL_MD)
  const parsed = skillMd ? parseSkillMd(decodeText(skillMd.bytes) ?? '') : null
  return parsed && 'frontmatter' in parsed ? parsed.frontmatter : null
}

function decodeFiles(input: PutPlatformSkillFilesInput['files']): SkillFolderFile[] {
  return input.map(({ path, text, base64 }) =>
    text !== undefined ? textFile(path, text) : { path, bytes: new Uint8Array(Buffer.from(base64 ?? '', 'base64')) },
  )
}

export async function listPlatformSkills(): Promise<{ skills: (PlatformSkillListItem & { fileCount: number })[] }> {
  const rows = await repository.listPlatformSkillRows()
  const manifests = await repository.listPlatformSkillManifests(rows.map(({ id }) => id))
  return { skills: rows.map((row) => ({ ...toListItem(row), fileCount: manifests.get(row.id)?.length ?? 0 })) }
}

async function findRow(skillId: string): Promise<PlatformSkillRow> {
  const row = await repository.findPlatformSkillRow(skillId)
  if (!row) throw new NotFoundError('Platform skill not found.')
  return row
}

export async function getPlatformSkill(skillId: string): Promise<{ skill: PlatformSkillDetail }> {
  const row = await findRow(skillId)
  const files = await repository.listPlatformSkillFiles(skillId)
  return {
    skill: {
      ...toListItem(row),
      files: files.map(({ path, content, size, sha256, isText }) => {
        const text = isText ? decodeText(content) : null
        return text !== null
          ? { path, size, sha256, isText, text }
          : { path, size, sha256, isText, base64: Buffer.from(content).toString('base64') }
      }),
    },
  }
}

export async function readPublishedSkillFiles(
  skillId: string,
  revision: string,
): Promise<{ skill_id: string; revision: string; files: { path: string; base64: string }[] }> {
  const row = await repository.findPlatformSkillRow(skillId)
  if (!row || !row.published) throw new NotFoundError('No published platform skill has this id.')
  if (row.revision !== revision) {
    throw new ConflictError('The skill has another revision now; resolve it again.', { revision: row.revision })
  }
  const files = await repository.listPlatformSkillFiles(skillId)
  if (folderRevision(files) !== revision) {
    throw new ConflictError('The skill changed while it was read; resolve it again.')
  }
  return {
    skill_id: row.id,
    revision: row.revision,
    files: files.map(({ path, content }) => ({ path, base64: Buffer.from(content).toString('base64') })),
  }
}

export async function exportPlatformSkill(skillId: string): Promise<{ fileName: string; zip: Uint8Array }> {
  const row = await findRow(skillId)
  const files = await repository.listPlatformSkillFiles(skillId)
  return { fileName: `${row.name}.zip`, zip: folderToZip(storedFolder(row.name, files)) }
}

export async function createPlatformSkill(
  input: CreatePlatformSkillInput,
  author: PlatformSkillActor,
  origin: PlatformSkillWriteOrigin = CONSOLE,
): Promise<{ skill: PlatformSkillListItem }> {
  assertAgentMayDeliver(input.delivery, origin)
  const skillMd = serialiseSkillMd(
    { name: input.name, description: input.description, metadata: input.metadata ?? {} },
    input.body,
  )
  const valid = validateSkillFolder({ name: input.name, files: [textFile(SKILL_MD, skillMd)] }, { holder: 'platform' })
  await assertNameIsFree(valid.name)
  const published = input.published ?? false
  const delivery = input.delivery ?? 'offer'
  const row = await repository.insertPlatformSkillFolder(
    {
      ...derivedColumns(valid),
      published,
      delivery,
      categoryId: await assertPlatformSkillCategory(input.categoryId),
      createdBy: author.userId,
      createdByEmail: author.email,
    },
    {
      files: valid.files,
      audit: audit('create', author, { revision: valid.revision, delivery, published }),
    },
  )
  return { skill: toListItem(row) }
}

function updateAction(existing: PlatformSkillRow, published: boolean | undefined): PlatformSkillAuditAction {
  if (published === undefined || published === existing.published) return 'update'
  return published ? 'publish' : 'unpublish'
}

export async function updatePlatformSkill(
  skillId: string,
  patch: PatchPlatformSkillInput,
  actor: PlatformSkillActor,
  origin: PlatformSkillWriteOrigin = CONSOLE,
): Promise<{ skill: PlatformSkillListItem }> {
  const existing = await findRow(skillId)
  if (patch.delivery !== existing.delivery) assertAgentMayDeliver(patch.delivery, origin)

  const touchesSkillMd = [patch.name, patch.description, patch.body, patch.metadata].some((field) => field !== undefined)
  let folder: Pick<ValidSkillFolder, 'files' | 'revision'> | null = null
  let columns: Partial<ReturnType<typeof derivedColumns>> = {}
  let dropActivationsOf: string | undefined
  if (touchesSkillMd) {
    const stored = storedFolder(existing.name, await repository.listPlatformSkillFiles(skillId))
    const current = frontmatterOf(stored.files) ?? { name: existing.name, description: existing.description, metadata: existing.metadata }
    const name = patch.name ?? existing.name
    const skillMd = serialiseSkillMd(
      {
        ...current,
        name,
        description: patch.description ?? existing.description,
        metadata: patch.metadata ?? existing.metadata,
      },
      patch.body ?? existing.body,
    )
    const files = [...stored.files.filter(({ path }) => path !== SKILL_MD), textFile(SKILL_MD, skillMd)]
    const valid = validateSkillFolder({ name, files }, { holder: 'platform' })
    dropActivationsOf = await assertRename(existing, valid.name)
    folder = valid
    columns = derivedColumns(valid)
  }

  const published = patch.published ?? existing.published
  const delivery = patch.delivery ?? existing.delivery
  const revision = folder?.revision ?? existing.revision
  const row = await repository.updatePlatformSkillFolder(
    skillId,
    {
      ...columns,
      published,
      delivery,
      ...(patch.categoryId !== undefined ? { categoryId: await assertPlatformSkillCategory(patch.categoryId) } : {}),
      updatedAt: new Date(),
    },
    {
      files: folder?.files ?? null,
      audit: audit(updateAction(existing, patch.published), actor, { revision, delivery, published }),
      ...(patch.revision !== undefined ? { expectedRevision: patch.revision } : {}),
      ...(dropActivationsOf ? { dropActivationsOf } : {}),
    },
  )
  return { skill: toListItem(row) }
}

async function replaceFolder(
  existing: PlatformSkillRow,
  folder: SkillFolder,
  action: 'files' | 'import',
  actor: PlatformSkillActor,
  origin: PlatformSkillWriteOrigin,
  expectedRevision: string | undefined,
): Promise<PlatformSkillRow> {
  if (expectedRevision !== undefined && expectedRevision !== existing.revision) {
    throw new ConflictError('The skill changed since you read it. Read it again and apply your change to that revision.', {
      revision: existing.revision,
    })
  }
  const valid = validateSkillFolder(folder, { holder: 'platform' })
  const before = await repository.listPlatformSkillFiles(existing.id)
  assertAgentKeepsScripts(existing, before, valid.files, origin)
  const dropActivationsOf = await assertRename(existing, valid.name)
  return repository.updatePlatformSkillFolder(
    existing.id,
    { ...derivedColumns(valid), updatedAt: new Date() },
    {
      files: valid.files,
      audit: audit(action, actor, { revision: valid.revision, delivery: existing.delivery, published: existing.published }),
      ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      ...(dropActivationsOf ? { dropActivationsOf } : {}),
    },
  )
}

export async function putPlatformSkillFiles(
  skillId: string,
  input: PutPlatformSkillFilesInput,
  actor: PlatformSkillActor,
  origin: PlatformSkillWriteOrigin = CONSOLE,
): Promise<{ skill: PlatformSkillListItem }> {
  const existing = await findRow(skillId)
  const files = decodeFiles(input.files)
  const name = frontmatterOf(files)?.name || existing.name
  const row = await replaceFolder(existing, { name, files }, 'files', actor, origin, input.revision)
  return { skill: toListItem(row) }
}

export async function importPlatformSkill(
  input: ImportPlatformSkillInput,
  actor: PlatformSkillActor,
  origin: PlatformSkillWriteOrigin = CONSOLE,
): Promise<{ skill: PlatformSkillListItem }> {
  const folder = folderFromZip(new Uint8Array(Buffer.from(input.zipBase64, 'base64')))
  const valid = validateSkillFolder(folder, { holder: 'platform' })
  const existing = await repository.findPlatformSkillRowByName(valid.name)
  if (existing) {
    if (!input.replace) {
      throw new ConflictError(`A platform skill named "${valid.name}" already exists. Import with \`replace: true\` to replace its files.`)
    }
    const row = await replaceFolder(existing, folder, 'import', actor, origin, input.revision)
    return { skill: toListItem(row) }
  }
  await assertNameIsFree(valid.name)
  const row = await repository.insertPlatformSkillFolder(
    { ...derivedColumns(valid), published: false, delivery: 'offer', createdBy: actor.userId, createdByEmail: actor.email },
    {
      files: valid.files,
      audit: audit('import', actor, { revision: valid.revision, delivery: 'offer', published: false }),
    },
  )
  return { skill: toListItem(row) }
}

export async function deletePlatformSkill(skillId: string, actor: PlatformSkillActor): Promise<{ deleted: true }> {
  const existing = await findRow(skillId)
  const deleted = await repository.deletePlatformSkillRow(
    skillId,
    audit('delete', actor, { revision: existing.revision, delivery: existing.delivery, published: existing.published }),
  )
  if (!deleted) throw new NotFoundError('Platform skill not found.')
  return { deleted: true }
}

export async function listPlatformSkillCategories(): Promise<{ categories: SkillCategoryListItem[] }> {
  const rows = await categoryRepository.listPlatformSkillCategories()
  return { categories: rows.map(toCategoryListItem) }
}

export async function createPlatformSkillCategory(
  input: CreateCategoryInput,
  author: { userId: string; email: string | null },
): Promise<{ category: SkillCategoryListItem }> {
  const existing = await categoryRepository.findPlatformSkillCategoryByName(input.name)
  if (existing) {
    throw new ConflictError(`A category named "${input.name}" already exists.`)
  }
  const visible = await categoryRepository.listPlatformSkillCategories(
    categoryRepository.CATEGORIES_LIST_LIMIT + 1,
  )
  if (visible.length >= categoryRepository.CATEGORIES_LIST_LIMIT) {
    throw new ConflictError(
      `Category limit reached (${categoryRepository.CATEGORIES_LIST_LIMIT}). Remove an unused category before adding another.`
    )
  }
  const row = await categoryRepository.insertCategory({
    organizationId: null,
    name: input.name,
    description: input.description ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdBy: author.userId,
    createdByEmail: author.email,
  })
  return { category: toCategoryListItem(row) }
}

export async function updatePlatformSkillCategory(
  categoryId: string,
  patch: PatchCategoryInput,
): Promise<{ category: SkillCategoryListItem }> {
  const existing = await categoryRepository.findPlatformSkillCategory(categoryId)
  if (!existing) throw new NotFoundError('Skill category not found.')

  if (patch.name !== undefined && patch.name !== existing.name) {
    const other = await categoryRepository.findPlatformSkillCategoryByName(patch.name)
    if (other) {
      throw new ConflictError(`A category named "${patch.name}" already exists.`)
    }
  }
  const row = await categoryRepository.updateCategory(categoryId, {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
    updatedAt: new Date(),
  })
  if (!row) throw new NotFoundError('Skill category not found.')
  return { category: toCategoryListItem(row) }
}

export async function deletePlatformSkillCategory(categoryId: string): Promise<{ deleted: true }> {
  const existing = await categoryRepository.findPlatformSkillCategory(categoryId)
  if (!existing) throw new NotFoundError('Skill category not found.')
  await categoryRepository.deleteCategory(categoryId)
  return { deleted: true }
}
