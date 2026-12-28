import { ago, ARCHIVE_FOLDERS, linkedFolder, listing, PLANS, PROJECT_FOLDERS, PROJECT_TOP, PROJECTS, serverFixture, serversFixture, SHARED_FOLDERS } from '@/features/file-server/fixtures'
import type { FolderLink, LinkedAtOnce } from '@/lib/file-server/folder-links'
import type { FileServersView, FileServerView, FolderToLink, KeptFile, LinkedFolder, LinkRequest } from '@/lib/file-server/wire'

export const OFFICE_STATES = ['none', 'connecting', 'code-error', 'no-download', 'connected', 'read', 'away', 'folder-away', 'several', 'linked', 'no-projects', 'link-error', 'loading', 'error'] as const
export const PROJECT_STATES = ['files', 'files-two', 'files-offer', 'files-member', 'files-away', 'server', 'server-empty', 'server-empty-member'] as const
export const FOLDER_STATES = ['folder', 'folder-reader', 'folder-loading', 'folder-empty', 'folder-server-away', 'folder-disk-away', 'folder-not-shared', 'folder-gone', 'folder-error', 'folder-unopened', 'folder-long', 'keep-some'] as const
export const STATES = [...OFFICE_STATES, ...PROJECT_STATES, ...FOLDER_STATES] as const
export type State = (typeof STATES)[number]

export const PROJECT = PROJECTS[0]
const CONNECTS_AFTER_MS = 6_000

const linkAt = (at: number, project: number): FileServerView['links'][number] => ({ folder: PROJECT_FOLDERS[at].folder, projectId: PROJECTS[project].id, projectName: PROJECTS[project].name })
const archive = serverFixture({ id: 'server-2', name: 'NAS-ARCHIV', platform: 'linux', folders: [{ name: 'Archiv', saves: false, problem: null }], reading: { files: 7_190, read: 7_190, withoutText: 912, waiting: 0 } })

const serversIn = (state: State): FileServerView[] => {
  if (['none', 'connecting', 'code-error', 'no-download'].includes(state)) return []
  if (state === 'read') return [serverFixture({ reading: { files: 48_210, read: 48_210, withoutText: 2_204, waiting: 0 } })]
  if (state === 'away') return [serverFixture({ connected: false, lastSeenAt: ago(19), links: [linkAt(0, 0)] })]
  if (state === 'folder-away') return [serverFixture({ folders: [{ name: 'Projekte', saves: true, problem: null }, { name: 'Archiv', saves: false, problem: 'unreachable' }] })]
  if (state === 'several') return [serverFixture(), archive]
  if (state === 'linked') return [serverFixture({ links: [linkAt(0, 0), linkAt(1, 1), linkAt(2, 2)] })]
  return [serverFixture()]
}

const second = linkedFolder({ path: '/server/2014_006 Lindengasse Dachausbau', name: '2014_006 Lindengasse Dachausbau', folder: 'Archiv/2014_006 Lindengasse Dachausbau', serverId: 'server-2', serverName: 'NAS-ARCHIV' })

const linkedIn = (state: State): LinkedFolder[] => {
  if (state === 'files-offer' || state.startsWith('server-empty')) return []
  if (state === 'files-away' || state === 'folder-server-away') return [linkedFolder({ connected: false, awaySince: ago(19) }), second]
  if (state === 'folder-disk-away') return [linkedFolder({ problem: 'unreachable' })]
  if (state === 'folder-not-shared') return [linkedFolder({ problem: 'not_shared' })]
  if (state === 'files-two' || state === 'server') return [linkedFolder(), second]
  return [linkedFolder()]
}

interface Office {
  state: State
  office: FileServersView
  folders: LinkedFolder[]
  codeMade: number | null
}

export const office: Office = { state: 'none', office: serversFixture(), folders: [], codeMade: null }

export function stage(state: State): void {
  const view = serversFixture(...serversIn(state))
  office.state = state
  office.office = state === 'no-download' ? { ...view, installers: view.installers.filter(({ system }) => system === 'windows') } : view
  office.folders = linkedIn(state)
  office.codeMade = null
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status })
const refusal = (reason: string, status: number): Response => json({ error: 'Refused', details: { reason } }, status)
const never = (): Promise<Response> => new Promise(() => undefined)
const later = (body: unknown, ms: number): Promise<Response> => new Promise((resolve) => setTimeout(() => resolve(json(body)), ms))

function servers(method: string): Response | Promise<Response> {
  if (method === 'POST') {
    if (office.state === 'code-error') return json({ error: 'Internal error' }, 500)
    office.codeMade = Date.now()
    return json({ code: '7K3QD-M9XTB-4RWHZ-P2VCE', expiresAt: ago(-1) })
  }
  if (office.state === 'loading') return never()
  if (office.state === 'error') return json({ error: 'Internal error' }, 500)
  if (office.state === 'connecting' && office.codeMade !== null && Date.now() - office.codeMade > CONNECTS_AFTER_MS && office.office.servers.length === 0) {
    office.office = { ...office.office, servers: [serverFixture({ connectedAt: ago(0), reading: { files: 48_210, read: 120, withoutText: 4, waiting: 48_090 } })] }
  }
  return json(office.office)
}

const HELD: ReadonlyMap<string, FolderToLink[]> = new Map([
  ['', SHARED_FOLDERS.map((shared) => ({ ...shared, likely: [{ projectId: PROJECT.id, projectName: PROJECT.name, score: 0.3 }] }))],
  ['Projekte', PROJECT_FOLDERS],
  ['Archiv', ARCHIVE_FOLDERS],
])

function toLink(serverId: string, path: string): Response {
  const server = office.office.servers.find(({ id }) => id === serverId)
  if (!server) return json({ error: 'Not found' }, 404)
  if (!server.connected) return refusal('server_away', 503)
  const names = new Set(server.folders.map(({ name }) => name))
  const folders = (HELD.get(path) ?? []).filter((folder) => path !== '' || names.has(folder.name))
  return json({ serverId, serverName: server.name, path, complete: true, folders })
}

const cannotBeLinked = (folder: string): boolean => office.state === 'link-error' && folder.includes('Mühlgasse')

function linkMany(serverId: string, links: readonly FolderLink[]): Promise<Response> {
  const linked = links.filter(({ folder }) => !cannotBeLinked(folder))
  for (const { projectId, folder } of linked) void link(projectId, 'PUT', { serverId, folder })
  const failed = links.filter(({ folder }) => cannotBeLinked(folder)).map((one) => ({ ...one, reason: 'folder_gone' }))
  return later({ linked, failed } satisfies LinkedAtOnce, 350)
}

function link(projectId: string, method: string, { serverId, folder }: LinkRequest): Response | Promise<Response> {
  if (cannotBeLinked(folder)) return json({ error: 'Internal error' }, 500)
  const projectName = PROJECTS.find(({ id }) => id === projectId)?.name ?? ''
  const without = (all: FileServerView['links']) => all.filter((one) => one.folder !== folder || one.projectId !== projectId)
  office.office = {
    ...office.office,
    servers: office.office.servers.map((server) =>
      server.id === serverId ? { ...server, links: method === 'PUT' ? [...without(server.links), { folder, projectId, projectName }] : without(server.links) } : server
    ),
  }
  if (projectId === PROJECT.id) {
    const name = folder.split('/').at(-1) ?? folder
    const others = office.folders.filter((one) => one.folder !== folder)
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

function browse({ path, name_contains: words, offset = 0, limit = 200 }: { path: string; name_contains?: string; offset?: number; limit?: number }): Response | Promise<Response> {
  if (office.state === 'folder-loading') return never()
  if (office.state === 'folder-error') return json({ error: 'Internal error' }, 500)
  if (office.state === 'folder-gone') return refusal('folder_gone', 404)
  if (office.state === 'folder-empty') return json(listing([]))
  const all = office.state === 'folder-long' ? LONG : path.endsWith('02 Pläne') ? PLANS : path.endsWith('2024_017 Lindengasse') ? PROJECT_TOP : []
  const found = words ? [...PROJECT_TOP, ...PLANS].filter((entry) => entry.kind === 'file' && entry.path.toLowerCase().includes(words.toLowerCase())) : all
  const next = offset + limit < found.length ? offset + limit : null
  const unopened = office.state === 'folder-unopened' ? [`${path}/05 Honorar`] : undefined
  return later(listing(found.slice(offset, offset + limit), { total: found.length, next_offset: next, complete: next === null, unopened }), 150)
}

function keep(paths: readonly string[]): Promise<Response> {
  const files = paths.map((path, at): KeptFile => {
    const name = path.split('/').at(-1) ?? path
    if (office.state === 'keep-some' && at % 3 === 2) return { path, status: 'failed', documentId: null, name, reason: 'too large' }
    return { path, status: office.state === 'keep-some' && at % 3 === 1 ? 'new_version' : 'kept', documentId: `document-${at}`, name }
  })
  return later({ files }, 900)
}

const SERVERS = /^\/api\/organization\/file-servers(?:\/([^/]+)(?:\/(folders|links))?)?$/
const OF_PROJECT = /^\/api\/projects\/([^/]+)\/server-(folders|files\/browse|files\/keep|files\/content)$/

export function answer({ pathname, searchParams }: URL, method: string, body: unknown): Response | Promise<Response> | null {
  if (pathname === '/api/projects') return json(office.state === 'no-projects' ? [] : PROJECTS)
  const [asked, serverId, about] = SERVERS.exec(pathname) ?? []
  if (asked && !serverId) return servers(method)
  if (asked && about === 'links') return linkMany(serverId, (body as { links: FolderLink[] }).links)
  if (asked && about) return toLink(serverId, searchParams.get('path') ?? '')
  if (asked) {
    office.office = { ...office.office, servers: office.office.servers.filter(({ id }) => id !== serverId) }
    return new Response(null, { status: 204 })
  }
  const [, projectId, act] = OF_PROJECT.exec(pathname) ?? []
  if (!projectId) return null
  if (act === 'folders') return method === 'GET' ? json({ folders: office.folders }) : link(projectId, method, body as LinkRequest)
  if (act === 'files/browse') return browse(body as Parameters<typeof browse>[0])
  if (act === 'files/keep') return keep((body as { paths: string[] }).paths)
  return new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } })
}
