import { ago, INVITATION, ARCHIVE_FOLDERS, copyRun, folderToLink, linkedFolder, listing, MANY_FOLDERS, openInvitation, PLANS_PARTLY_FILED, PROJECT_FOLDERS, PROJECT_TOP, PROJECTS, serverCopied, serverFixture, serversFixture, SHARED_FOLDERS, updateFixture } from '@/features/file-server/fixtures'
import { namedLike } from '@/features/file-server/lib/named-like'
import type { KeepPlan, KeepRunView, StartKeepRun } from '@/lib/file-server/keep-runs/types'
import type { FolderLink, LinkedAtOnce } from '@/lib/file-server/folder-links'
import { DOCUMENT_BIN_RUNS_PATH } from '@/lib/projects/document-bin-runs/client'
import type { DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import { answerDocument, contentOnServer, FOLDERS, onDay } from './project-files'
import { HOLDS_PROJECTS, LINK_USED, type FilingPlace } from '@/lib/file-server/wire'
import type { FileServersView, FileServerView, FolderToLink, KeepRequest, KeptFile, LinkedFolder, LinkFolderRequest, NewerOnServer } from '@/lib/file-server/wire'

export const OFFICE_STATES = ['none', 'connecting', 'code-error', 'no-download', 'only-line', 'connected', 'many', 'make-error', 'read', 'away', 'signed-off', 'folder-away', 'update-stuck', 'update-failed', 'update-by-hand', 'several', 'linked', 'linked-wide', 'whole-office', 'open-links', 'no-projects', 'link-error', 'loading', 'error'] as const
export const PROJECT_STATES = ['files', 'files-two', 'files-offer', 'files-asked', 'files-no-server', 'files-member', 'files-ask-member', 'files-away', 'files-missing', 'files-renamed', 'files-fresh', 'files-next-index', 'details', 'details-updated'] as const
export const FOLDER_STATES = ['folder', 'folder-reader', 'folder-loading', 'folder-empty', 'folder-server-away', 'folder-disk-away', 'folder-not-shared', 'folder-gone', 'folder-error', 'folder-unopened', 'folder-long', 'folder-copying', 'folder-copy-waits', 'folder-copy-stopped', 'folder-copied', 'folder-alike', 'folder-new-tree', 'folder-same-plan', 'keep-some'] as const
export const LINK_STATES = ['invited', 'invited-refused', 'invited-used', 'invited-unread', 'invited-failed'] as const
export const STATES = [...OFFICE_STATES, ...LINK_STATES, ...PROJECT_STATES, ...FOLDER_STATES] as const
export type State = (typeof STATES)[number]

export const PROJECT = PROJECTS[0]
const LAST_EVENING = onDay(1, 17, 42)
const CONNECTS_AFTER_MS = 6_000

const linkAt = (at: number, project: number): FileServerView['links'][number] => ({ folder: PROJECT_FOLDERS[at].folder, projectId: PROJECTS[project].id, projectName: PROJECTS[project].name, missing: false })
const archive = serverFixture({ id: 'server-2', name: 'NAS-ARCHIV', platform: 'linux', folders: [{ name: 'Archiv', saves: false, problem: null }], reading: { files: 7_190, read: 7_190, withoutText: 912, waiting: 0 } })

const isBusyOffice = (state: State): boolean => state === 'many' || state === 'make-error' || state === 'no-projects'

const serversIn = (state: State): FileServerView[] => {
  if (['none', 'connecting', 'code-error', 'no-download', 'only-line'].includes(state)) return []
  if (isBusyOffice(state)) return [serverFixture({ folders: [{ name: 'Projekte', saves: true, problem: null }] })]
  if (state === 'read') return [serverFixture({ reading: { files: 48_210, read: 48_210, withoutText: 2_204, waiting: 0 } })]
  if (state === 'away') return [serverFixture({ connected: false, lastSeenAt: LAST_EVENING, links: [linkAt(0, 0)] })]
  if (state === 'signed-off') return [serverFixture({ connected: false, signedOff: true, lastSeenAt: LAST_EVENING, links: [linkAt(0, 0)] })]
  if (state === 'folder-away') return [serverFixture({ folders: [{ name: 'Projekte', saves: true, problem: null }, { name: 'Archiv', saves: false, problem: 'unreachable' }] })]
  if (state === 'update-stuck') return [serverFixture({ update: updateFixture('stuck', { problem: 'update_failed', host: 'github.com' }) })]
  if (state === 'update-failed') return [serverFixture({ update: updateFixture('failed') })]
  if (state === 'update-by-hand') return [serverFixture({ platform: 'linux', update: updateFixture('by_hand') })]
  if (state === 'several') return [serverFixture(), archive]
  if (state === 'linked') return [serverFixture({ links: [linkAt(0, 0), { ...linkAt(1, 1), missing: true }, linkAt(2, 2)] })]
  if (state === 'whole-office') return [serverFixture({ folders: [{ name: 'Büro', saves: true, problem: null }], links: [linkAt(0, 0), linkAt(1, 1), linkAt(2, 2)].map((link) => ({ ...link, folder: `Büro/${link.folder}` })) })]
  if (state === 'linked-wide') return [serverFixture({ links: [linkAt(0, 0), linkAt(1, 1), { ...linkAt(2, 2), folder: 'Projekte' }] })]
  return [serverFixture()]
}

const second = linkedFolder({ path: '/server/2014_006 Lindengasse Dachausbau', name: '2014_006 Lindengasse Dachausbau', folder: 'Archiv/2014_006 Lindengasse Dachausbau', serverId: 'server-2', serverName: 'NAS-ARCHIV' })

const linkedIn = (state: State): LinkedFolder[] => {
  if (['files-offer', 'files-asked', 'files-ask-member', 'files-no-server'].includes(state)) return []
  if (state === 'files-away' || state === 'folder-server-away') return [linkedFolder({ connected: false, awaySince: LAST_EVENING }), second]
  if (state === 'folder-disk-away') return [linkedFolder({ problem: 'unreachable' })]
  if (state === 'folder-not-shared') return [linkedFolder({ problem: 'not_shared' })]
  if (state === 'files-missing') return [linkedFolder({ problem: 'missing' }), second]
  if (state === 'files-renamed') return [linkedFolder({ folder: 'Projekte/Fertig/2024_017 Lindengasse 12 übergeben' })]
  if (state === 'files-two') return [linkedFolder(), second]
  return [linkedFolder()]
}

const OLD_PLANS = '/server/2024_017 Lindengasse/02 Pläne/_alt'
const PLANS_COPIED = Array.from({ length: 2900 }, (_, at): KeptFile => ({ path: `${OLD_PLANS}/S-${at + 1}.pdf`, name: `S-${at + 1}.pdf`, status: 'kept', documentId: `document-${at}`, filedIn: { folderId: 'f-plans', path: '02 Pläne', isNew: false } }))
const COPIED_EACH_SECOND = 40

const copiesIn = (state: State): Office['copies'] => {
  const run = (over: Partial<KeepRunView>) => [{ run: copyRun({ folder: OLD_PLANS, total: 200, ...over }), since: Date.now() }]
  if (state === 'folder-copying') return run({ total: 604, files: PLANS_COPIED.slice(0, 180) })
  if (state === 'folder-copy-waits') return run({ problem: 'server_away', files: PLANS_COPIED.slice(0, 17) })
  if (state === 'folder-copy-stopped') return run({ status: 'stopped', problem: 'server_away', left: 183, files: PLANS_COPIED.slice(0, 17) })
  if (state === 'folder-copied') return run({ status: 'copied', files: [...PLANS_COPIED.slice(0, 198), ...['plot.log', 'S-101_C.bak'].map(stayed)] })
  return []
}

interface Office {
  state: State
  office: FileServersView
  folders: LinkedFolder[]
  projects: { id: string; name: string }[]
  copies: { run: KeepRunView; since: number }[]
  stagedAt: number
}

export const office: Office = { state: 'none', office: serversFixture(), folders: [], projects: [], copies: [], stagedAt: 0 }

export function stage(state: State): void {
  const view = serversFixture(...serversIn(state))
  office.state = state
  office.office = { ...view, invitations: state === 'open-links' ? [openInvitation({ expiresAt: ago(-3 * 24) }), openInvitation({ id: 'b'.repeat(64), madeBy: 'Jakob Huber' })] : [], containerImage: state === 'no-download' ? null : view.containerImage, installers: state === 'no-download' ? [] : view.installers.map((one) => (state === 'only-line' ? { ...one, href: null } : one)) }
  office.projects = state === 'no-projects' ? [] : isBusyOffice(state) ? PROJECTS.slice(0, 3) : [...PROJECTS]
  office.folders = linkedIn(state)
  office.copies = copiesIn(state)
  office.stagedAt = Date.now()
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status })
const refusal = (reason: string, status: number, details = {}): Response => json({ error: 'Refused', details: { reason, ...details } }, status)
const HELD_THERE = { folders: 48, files: 41_020, names: PROJECT_FOLDERS.slice(0, 3).map(({ name }) => name) }
const IN_PROJECT = ['Jakob Huber', 'Clara Steiner', 'Bernd Kogler', 'Miriam Lang', 'Paul Wurm', 'Eva Prieler']
const isWhole = (folder: string): boolean => folder.split('/').at(-1) === 'Projekte'
const never = (): Promise<Response> => new Promise(() => undefined)
const later = (body: unknown, ms: number): Promise<Response> => new Promise((resolve) => setTimeout(() => resolve(json(body)), ms))

function servers(method: string, asLink = false): Response | Promise<Response> {
  if (method === 'POST') {
    if (office.state === 'code-error') return json({ error: 'Internal error' }, 500)
    if (asLink) office.office = { ...office.office, invitations: [...office.office.invitations, openInvitation({ id: 'c'.repeat(64) })] }
    return json({ code: '7K3QD-M9XTB-4RWHZ-P2VCE', expiresAt: ago(-1) })
  }
  if (office.state === 'loading') return never()
  if (office.state === 'error') return json({ error: 'Internal error' }, 500)
  if (office.state === 'connecting' && Date.now() - office.stagedAt > CONNECTS_AFTER_MS && office.office.servers.length === 0) {
    office.office = { ...office.office, servers: [serverFixture({ connectedAt: ago(0), reading: { files: 48_210, read: 120, withoutText: 4, waiting: 48_090 } })] }
  }
  return json(office.office)
}

const HELD: ReadonlyMap<string, FolderToLink[]> = new Map([
  ['', [...SHARED_FOLDERS, folderToLink('Büro')].map((shared) => ({ ...shared, likely: [{ projectId: PROJECT.id, projectName: PROJECT.name, score: 0.3, because: 'name' as const, sure: false }] }))],
  ['Projekte', PROJECT_FOLDERS],
  ['Archiv', ARCHIVE_FOLDERS],
  ['Büro', [folderToLink('Büro/Projekte', { files: 41_020, modified: ago(3), holds: 48 }), ...PROJECT_FOLDERS.map((one) => ({ ...one, folder: `Büro/${one.folder}` })), folderToLink('Büro/Vorlagen', { files: 84 })]],
])

const inside = (path: string): FolderToLink[] => (path.endsWith('Lindengasse') ? PROJECT_TOP.filter(({ kind }) => kind === 'folder').map((one) => folderToLink(`${path}/${one.path.split('/').at(-1)}`, { files: one.files, modified: one.modified })) : [])

function toLink(serverId: string, path: string): Response {
  const server = office.office.servers.find(({ id }) => id === serverId)
  if (!server) return json({ error: 'Not found' }, 404)
  if (!server.connected) return refusal('server_away', 503)
  const names = new Set(server.folders.map(({ name }) => name))
  const folders = (isBusyOffice(office.state) && path === 'Projekte' ? MANY_FOLDERS : (HELD.get(path) ?? inside(path)))
    .filter((folder) => path !== '' || names.has(folder.name))
    .map((folder) => (office.state === 'no-projects' ? { ...folder, likely: [] } : folder))
  return json({ serverId, serverName: server.name, path, missing: [], files: path.endsWith('Lindengasse') ? PROJECT_TOP.filter(({ kind }) => kind === 'file').map((one) => one.path.split('/').at(-1) ?? '') : [], complete: true, folders })
}

const cannotBeLinked = (folder: string): boolean => office.state === 'link-error' && folder.includes('Mühlgasse')

function makeProject(name: string): Promise<Response> | Response {
  if (office.state === 'make-error' && name.includes('Bauhof')) return json({ error: 'Internal error' }, 500)
  const project = { id: `project-${office.projects.length + 1}`, name }
  office.projects = [...office.projects, project]
  return later(project, 700)
}

function linkMany(serverId: string, links: readonly FolderLink[]): Promise<Response> {
  const linked = links.filter(({ folder, confirmed }) => !cannotBeLinked(folder) && (confirmed || !isWhole(folder)))
  for (const { projectId, folder } of linked) void link(projectId, 'PUT', { serverId, folder, confirmed: true })
  const failed = links.filter(({ folder }) => cannotBeLinked(folder)).map((one) => ({ ...one, reason: 'folder_gone' }))
  const whole = links.filter((one) => !linked.includes(one) && isWhole(one.folder)).map((one) => ({ ...one, reason: HOLDS_PROJECTS, held: HELD_THERE }))
  return later({ linked, failed: [...failed, ...whole] } satisfies LinkedAtOnce, 350)
}

function link(projectId: string, method: string, { serverId, folder, replaces, confirmed }: LinkFolderRequest): Response | Promise<Response> {
  if (method === 'PUT' && isWhole(folder) && !confirmed) return refusal(HOLDS_PROJECTS, 409, HELD_THERE)
  if (cannotBeLinked(folder)) return json({ error: 'Internal error' }, 500)
  const projectName = office.projects.find(({ id }) => id === projectId)?.name ?? ''
  const without = (all: FileServerView['links']) => all.filter((one) => one.folder !== folder || one.projectId !== projectId)
  office.office = {
    ...office.office,
    servers: office.office.servers.map((server) =>
      server.id === serverId ? { ...server, links: method === 'PUT' ? [...without(server.links), { folder, projectId, projectName, missing: false }] : without(server.links) } : server
    ),
  }
  if (projectId === PROJECT.id) {
    const name = folder.split('/').at(-1) ?? folder
    const others = office.folders.filter((one) => one.folder !== folder && one.folder !== replaces)
    office.folders = method === 'PUT' ? [...others, linkedFolder({ path: `/server/${name}`, name, folder, serverId })] : others
  }
  return later({ folders: office.folders }, 350)
}

const LONG = Array.from({ length: 460 }, (_, at) => ({
  path: `/server/2024_017 Lindengasse/04 Schriftverkehr/2026-${String((at % 12) + 1).padStart(2, '0')}-12_Besprechungsprotokoll_Nr-${at + 1}.pdf`,
  kind: 'file' as const,
  size: 180_000 + at * 900,
  modified: ago(at * 20),
}))

function browse({ path, name_contains: words, depth = 1, offset = 0, limit = 200 }: { path: string; name_contains?: string; depth?: number; offset?: number; limit?: number }): Response | Promise<Response> {
  if (office.state === 'folder-loading') return never()
  if (office.state === 'folder-error') return json({ error: 'Internal error' }, 500)
  if (office.state === 'folder-gone') return refusal('folder_gone', 404)
  if (office.state === 'folder-empty') return json(listing([]))
  const all = office.state === 'folder-long' ? LONG : path.endsWith('02 Pläne') ? PLANS_PARTLY_FILED : path.endsWith('2024_017 Lindengasse') ? PROJECT_TOP : depth > 1 ? LONG.slice(0, 34).map((one) => ({ ...one, path: `${path}/${one.path.split('/').at(-1)}` })) : []
  const found = words ? (namedLike(listing([...PROJECT_TOP, ...PLANS_PARTLY_FILED]), words)?.entries ?? []) : all
  const next = offset + limit < found.length ? offset + limit : null
  const unopened = office.state === 'folder-unopened' ? [`${path}/05 Honorar`] : undefined
  return later(listing(found.slice(offset, offset + limit), { total: found.length, next_offset: next, complete: next === null, unopened }), 150)
}

const destinationOf = (folder: string): FilingPlace => {
  const name = folder.split('/').at(-1) ?? ''
  if (office.state === 'folder-alike') return { folderId: null, path: '02 Pläne', isNew: true, startsTree: true, alike: { folderId: 'f-plans', path: '02 Ausführungsplanung' } }
  if (office.state === 'folder-new-tree') return { folderId: null, path: '04_Ausführung/Pläne', isNew: true, startsTree: true }
  const known = FOLDERS.find((one) => one.name === name.replace(/^\d+ /, ''))
  return known ? { folderId: known.id, path: known.name, isNew: false } : folder.split('/').length > 3 ? { folderId: null, path: name, isNew: true } : { folderId: null, path: '', isNew: false }
}

const NEXT_INDEX: NewerOnServer = { documentId: 'document-1', name: 'EP_Grundriss_EG_1-100_Index-C.pdf', path: '/server/2024_017 Lindengasse/02 Pläne/EP_Grundriss_EG_1-100_Index-D.pdf', modified: ago(20), isNextIndex: true }

const newer = (): NewerOnServer[] =>
  office.state === 'files-next-index'
    ? [NEXT_INDEX]
    : [
        ...PLANS_PARTLY_FILED.flatMap(({ path, modified = '', in_project: copy }) => (copy?.newer ? [{ documentId: copy.document_id, name: path.split('/').at(-1) ?? path, path, modified, isNextIndex: false }] : [])),
        NEXT_INDEX,
      ]

const binRun = (documentIds: string[]): Partial<DocumentBinRunView> => ({ id: 'bin-run', status: 'binned', total: documentIds.length, done: documentIds.length, binned: documentIds, refused: [], restored: [], restoreFailed: [], restorableUntil: null, subpages: 0, folders: { binned: [], refused: [], restored: [], restoreFailed: [] } })

function keep({ paths, folderId, documentId, sameName }: KeepRequest): Promise<Response> {
  const files = paths.map((path, at): KeptFile => {
    const name = path.split('/').at(-1) ?? path
    const similar = name.split('_').slice(1).join('_')
    if (office.state === 'folder-same-plan' && documentId) return { path, status: 'new_version', documentId: `document-${at}`, name, filedIn: { folderId: 'f-plans', path: '02 Ausführungsplanung', isNew: false }, follows: { documentId, name: similar } }
    if (office.state === 'folder-same-plan' && sameName === 'ask') return { path, status: 'name_taken', documentId: null, name, conflict: { reason: 'name_conflict', name, folderId: null, existingDocumentId: 'document-old', existingName: similar, suggestedName: name, samePlan: true } }
    if (office.state === 'keep-some' && at % 3 === 2) return { path, status: 'failed', documentId: null, name, reason: 'too large', problem: 'too_large' }
    return { path, status: office.state === 'keep-some' && at % 3 === 1 ? 'new_version' : 'kept', documentId: `document-${at}`, name, ...(folderId === undefined ? { filedIn: { ...destinationOf(path.slice(0, path.lastIndexOf('/'))), folderId: 'f-new' } } : {}) }
  })
  return later({ files }, 900)
}

function copyNow({ run, since }: Office['copies'][number]): KeepRunView {
  if (run.status !== 'copying' || run.problem) return copyRun({ ...run, done: run.files.length })
  const done = Math.min(run.total, run.files.length + Math.floor(((Date.now() - since) / 1000) * COPIED_EACH_SECOND))
  return copyRun({ ...run, status: done === run.total ? 'copied' : 'copying', done, files: PLANS_COPIED.slice(0, done) })
}

function copies(method: string, asked: StartKeepRun): Response {
  if (method === 'GET') return json({ runs: office.copies.map((one) => ({ ...copyNow(one), files: [] })) })
  const copy = { run: copyRun({ id: `copy-${office.copies.length}`, folder: asked.folder ?? null, total: asked.paths?.length ?? HEAVY.files }), since: Date.now() }
  office.copies = [copy, ...office.copies]
  return json(copyNow(copy), 202)
}

function aCopy(id: string, act: string | undefined, method: string, after: number): Response {
  const copy = office.copies.find(({ run }) => run.id === id)
  if (!copy) return json({ error: 'Not found' }, 404)
  if (method === 'DELETE') {
    office.copies = office.copies.filter((one) => one !== copy)
    return new Response(null, { status: 204 })
  }
  const now = copyNow(copy)
  if (act === 'stop') copy.run = { ...now, status: 'stopped', problem: 'by_person', left: now.total - now.done }
  if (act === 'continue') {
    copy.run = { ...now, status: 'copying', problem: null, left: 0 }
    copy.since = Date.now()
  }
  const run = copyNow(copy)
  return json(act ? run : { ...run, files: run.files.slice(after) })
}

const HEAVY: KeepPlan = { files: 592, bytes: 3_400_000_000, alreadyThere: 12, notTaken: 2, unopened: 0, complete: true, most: 5000 }
const stayed = (name: string): KeptFile => ({ path: `${OLD_PLANS}/${name}`, name, status: 'failed', documentId: null, problem: 'file_type' })
const COPY = /^\/api\/projects\/[^/]+\/server-files\/keep-runs(?:\/([^/]+)(?:\/(stop|continue))?)?$/
const SERVERS = /^\/api\/organization\/file-servers(?:\/([^/]+)(?:\/(folders|links|copies))?)?$/
const INVITATION_OF_OFFICE = /^\/api\/organization\/file-servers\/invitations\/([^/]+)$/
const OF_PROJECT = /^\/api\/projects\/([^/]+)\/server-(folders|folders\/request|files\/browse|files\/keep|files\/destination|files\/newer|files\/content)$/

function invitation(): Response {
  if (office.state === 'invited-refused') return json({ error: 'Used up' }, 401)
  if (office.state === 'invited-used') return refusal(LINK_USED, 409)
  if (office.state === 'invited-unread') return json({ error: 'Internal error' }, 500)
  return json(INVITATION)
}

export function answer({ pathname, searchParams }: URL, method: string, body: unknown): Response | Promise<Response> | null {
  if (pathname === DOCUMENT_BIN_RUNS_PATH) return json(binRun((body as { documentIds: string[] }).documentIds))
  if (pathname === '/api/file-server/invitation') return invitation()
  if (pathname === '/api/projects') return method === 'POST' ? makeProject((body as { name: string }).name) : json(office.projects)
  if (pathname.endsWith('/members')) return json({ members: IN_PROJECT.map((name) => ({ userId: name, name, email: null, profilePictureUrl: null, role: 'project-editor' })), nextCursor: null })
  if (method === 'DELETE' && pathname.startsWith('/api/projects/')) {
    office.projects = office.projects.filter(({ id }) => pathname !== `/api/projects/${id}`)
    return json({ status: 'pending' })
  }
  const [, withdrawn] = INVITATION_OF_OFFICE.exec(pathname) ?? []
  if (withdrawn) {
    office.office = { ...office.office, invitations: office.office.invitations.filter(({ id }) => id !== withdrawn) }
    return new Response(null, { status: 204 })
  }
  const [asked, serverId, about] = SERVERS.exec(pathname) ?? []
  if (asked && !serverId) return servers(method, (body as { asLink?: boolean } | null)?.asLink)
  if (asked && about === 'links') return linkMany(serverId, (body as { links: FolderLink[] }).links)
  if (asked && about === 'copies') return json({ copies: [serverCopied(), serverCopied({ documentId: 'doc-2', name: 'Lageplan_Index_C.pdf', path: 'Projekte/2024_017 Lindengasse/Pläne/Lageplan_Index_C.pdf', copiedBy: 'Clara Hofer', copiedAt: ago(20) })], complete: true })
  if (asked && about) return toLink(serverId, searchParams.get('path') ?? '')
  if (asked) {
    const { servers: all } = office.office
    office.office = {
      ...office.office,
      servers: searchParams.has('forgetFolders') ? all.filter(({ id }) => id !== serverId) : all.map((one) => (one.id === serverId ? { ...one, connected: false, signedOff: true } : one)),
    }
    return new Response(null, { status: 204 })
  }
  const [copying, copyId, copyAct] = COPY.exec(pathname) ?? []
  if (copyId) return aCopy(copyId, copyAct, method, Number(searchParams.get('after') ?? 0))
  if (copying) return copies(method, body as StartKeepRun)
  if (pathname.endsWith('/server-files/keep-plan')) return json(searchParams.get('folder')?.endsWith('_alt') ? HEAVY : { ...HEAVY, files: 34, bytes: 48_000_000, alreadyThere: 0 })
  const [, projectId, act] = OF_PROJECT.exec(pathname) ?? []
  if (!projectId) return answerDocument(pathname, office.state === 'details-updated', searchParams.get('versionId'))
  if (act === 'folders') return method === 'GET' ? json({ folders: office.folders }) : link(projectId, method, body as LinkFolderRequest)
  if (act === 'folders/request') return json({ asked: true, askedOf: ['Anna Berger'] })
  if (act === 'files/browse') return browse(body as Parameters<typeof browse>[0])
  if (act === 'files/keep') return keep(body as KeepRequest)
  if (act === 'files/destination') return json(destinationOf(searchParams.get('folder') ?? ''))
  if (act === 'files/newer') return json({ documents: newer() })
  return contentOnServer(searchParams.get('path') ?? '')
}
