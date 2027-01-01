import type { ServerEntry, ServerListing } from '@/adapters/api/file-server-client'
import type { KeepRunView } from '@/lib/file-server/keep-runs/types'
import type { FileServerInstaller, FileServerInvitation, FileServerPlatform, FileServersView, FileServerView, FolderToLink, KeptStatus, LinkedFolder, OpenInvitation, ServerCopied, ServerUpdate } from '@/lib/file-server/wire'

const HOUR = 3_600_000
export const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString()

const VERSION = '0.1.0.148'
const installer = (system: FileServerPlatform, script: string): FileServerInstaller => ({
  system,
  version: VERSION,
  href: system === 'linux' ? null : `/api/file-server/installer/${system}`,
  systemWarns: false,
  script: { url: `https://downloads.example.com/file-server/${VERSION}/${script}`, sha256: '5c'.repeat(32) },
})
export const IMAGE = `ghcr.io/office/file-server:${VERSION}`
export const INSTALLERS: FileServerInstaller[] = [
  installer('windows', `install-${VERSION}.ps1`),
  installer('macos', `install-${VERSION}.sh`),
  installer('linux', `install-${VERSION}.sh`),
]

export const serverFixture = (more: Partial<FileServerView> = {}): FileServerView => ({
  id: 'server-1',
  name: 'SRV-BUERO',
  platform: 'windows',
  version: VERSION,
  connected: true,
  signedOff: false,
  connectedAt: ago(1),
  connectedBy: 'Anna Berger',
  lastSeenAt: ago(0),
  folders: [
    { name: 'Projekte', saves: true, problem: null },
    { name: 'Archiv', saves: false, problem: null },
  ],
  reading: { files: 48_210, read: 31_990, withoutText: 2_204, waiting: 16_220 },
  update: { version: VERSION, state: 'current', problem: null, host: null },
  links: [],
  ...more,
})

export const serverCopied = (more: Partial<ServerCopied> = {}): ServerCopied => ({ documentId: 'doc-1', name: 'Brandschutzkonzept.pdf', projectId: 'lindengasse', projectName: 'Wohnhaus Lindengasse', path: 'Projekte/2024_017 Lindengasse/Gutachten/Brandschutzkonzept.pdf', copiedBy: 'Anna Berger', copiedAt: ago(2), ...more })

export const updateFixture = (state: ServerUpdate['state'], more: Partial<ServerUpdate> = {}): ServerUpdate => ({ version: '0.2.0.12', state, problem: null, host: null, ...more })

export const serversFixture = (...servers: FileServerView[]): FileServersView => ({ servers, installers: INSTALLERS, containerImage: IMAGE, invitations: [] })

export const openInvitation = (more: Partial<OpenInvitation> = {}): OpenInvitation => ({ id: 'a'.repeat(64), madeBy: 'Anna Berger', expiresAt: ago(-7 * 24), ...more })

export const INVITATION: FileServerInvitation = {
  organizationName: 'Berger Architekten',
  invitedBy: { name: 'Anna Berger', email: 'anna@berger-architekten.example' },
  expiresAt: ago(-6 * 24),
  installers: INSTALLERS.map((one) => ({ ...one, href: one.href && `/api/file-server/invitation/${one.system}` })),
  containerImage: IMAGE,
}

export const PROJECTS = [
  { id: 'lindengasse', name: 'Wohnhaus Lindengasse' },
  { id: 'muehlgasse', name: 'Volksschule Mühlgasse' },
  { id: 'favoriten', name: 'Sanierung Amtshaus Favoriten' },
  { id: 'laende', name: 'Bürohaus Lände 3' },
  { id: 'stammersdorf', name: 'Kindergarten Stammersdorf' },
  { id: 'semmering', name: 'Hotel Semmering Gästetrakt' },
]

export const folderToLink = (folder: string, more: Partial<FolderToLink> = {}): FolderToLink => ({
  folder,
  name: folder.split('/').at(-1) ?? folder,
  files: 640,
  modified: ago(30),
  linkedTo: [],
  likely: [],
  holds: null,
  ...more,
})

const likely = (id: string, score: number): FolderToLink['likely'][number] => ({
  projectId: id,
  projectName: PROJECTS.find((project) => project.id === id)?.name ?? id,
  score,
  because: score >= 0.75 ? 'number' : 'name',
  sure: score >= 0.75,
})

export const PROJECT_FOLDERS: FolderToLink[] = [
  folderToLink('Projekte/2024_017 Lindengasse', { files: 1_843, modified: ago(3), likely: [likely('lindengasse', 0.93)] }),
  folderToLink('Projekte/2023_009 VS Mühlgasse', { files: 5_210, modified: ago(26), likely: [likely('muehlgasse', 0.88)] }),
  folderToLink('Projekte/2025_003 Amtshaus Favoriten', { files: 932, modified: ago(50), likely: [likely('favoriten', 0.9), likely('laende', 0.2)] }),
  folderToLink('Projekte/2022_041 Lände', { files: 12_044, modified: ago(700), likely: [likely('laende', 0.61)] }),
  folderToLink('Projekte/2025_011 KIGA 1210', { files: 318, modified: ago(8), likely: [likely('stammersdorf', 0.31)] }),
  folderToLink('Projekte/2021_002 Zubau Hietzing', { files: 2_760, modified: ago(9_000) }),
  folderToLink('Projekte/_Vorlagen', { files: 84, modified: ago(2_000) }),
]
export const ARCHIVE_FOLDERS: FolderToLink[] = [
  folderToLink('Archiv/2014_006 Lindengasse Dachausbau', { files: 1_120, modified: ago(90_000), likely: [likely('lindengasse', 0.57)] }),
  folderToLink('Archiv/2009_013 Pfarrhof', { files: 410, modified: ago(120_000) }),
]
const YEARS_OF_WORK = [
  '2016_005 Pfarrhof Sievering', '2016_011 Stiegenhaus Burggasse', '2017_002 EFH Kogler', '2017_008 Dachausbau Zieglergasse', '2017_014 Tischlerei Wurm',
  '2018_003 Reihenhäuser Aspern', '2018_006 Ordination Dr. Leitner', '2018_010 Umbau Café Rathaus', '2019_001 Wohnbau Attemsgasse', '2019_004 Feuerwehr Haslau',
  '2019_007 Loft Lindengasse 40', '2019_012 EFH Steiner', '2020_002 Volksschule Laaben', '2020_005 Weingut Prieler', '2020_009 Gartenhaus Mauer',
  '2020_013 Bürohaus Handelskai', '2021_001 EFH Brandl', '2021_006 Gemeindeamt Pressbaum', '2021_009 Aufstockung Neubaugasse', '2021_015 Bootshaus Rust',
  '2022_004 Wohnhaus Kaiserstraße', '2022_008 Werkstatt Lebenshilfe', '2022_012 Ferienhaus Altaussee', '2023_003 Pfarrsaal Grinzing', '2023_007 Wohnbau Seestadt J4B',
  '2023_013 Umbau Hauptplatz 3', '2024_005 Hofhaus Margareten', '2024_011 Kindergarten Breitensee', '2024_020 Sanierung Zinshaus Wieden', '2025_006 Tierarztpraxis Hollabrunn',
  '2025_009 Kapelle St. Anton', '2025_014 Wohnbau Nordwestbahnhof', '2026_002 Musikschule Baden', '2026_004 EFH Hofer', '2026_007 Bauhof Traiskirchen', '2026_009 Wettbewerb Campus Ost',
]
const AT_WORK = 9
/** An office’s usual server: four dozen folders, and three projects in the workspace. */
export const MANY_FOLDERS: FolderToLink[] = [
  ...PROJECT_FOLDERS.slice(0, 3),
  ...YEARS_OF_WORK.map((name, at) => {
    const left = YEARS_OF_WORK.length - at
    return folderToLink(`Projekte/${name}`, { files: 300 + ((at * 737) % 5_200), modified: ago(left <= AT_WORK ? 20 + left * 190 : 2_400 + left * 1_900) })
  }),
  folderToLink('Projekte/_Vorlagen', { files: 84, modified: ago(200) }),
  folderToLink('Projekte/Buchhaltung', { files: 4_120, modified: ago(30) }),
]
/** The start of the server: its two shared folders look like projects because projects lie in them. */
export const SHARED_FOLDERS: FolderToLink[] = [
  folderToLink('Projekte', { files: 41_020, modified: ago(3), likely: [] }),
  folderToLink('Archiv', { files: 7_190, modified: ago(90_000), likely: [] }),
]

export const linkedFolder = (more: Partial<LinkedFolder> = {}): LinkedFolder => ({
  path: '/server/2024_017 Lindengasse',
  name: '2024_017 Lindengasse',
  folder: 'Projekte/2024_017 Lindengasse',
  serverId: 'server-1',
  serverName: 'SRV-BUERO',
  connected: true,
  awaySince: null,
  signedOff: false,
  problem: null,
  saves: true,
  linkedAt: ago(40),
  ...more,
})

const folder = (path: string, files: number, modified: string): ServerEntry => ({ path, kind: 'folder', files, modified })
const file = (path: string, size: number, modified: string): ServerEntry => ({ path, kind: 'file', size, modified })
const AT = '/server/2024_017 Lindengasse'

export const PROJECT_TOP: ServerEntry[] = [
  folder(`${AT}/01 Bescheide`, 24, ago(4_000)),
  folder(`${AT}/02 Pläne`, 912, ago(3)),
  folder(`${AT}/03 Statik`, 143, ago(170)),
  folder(`${AT}/04 Schriftverkehr`, 688, ago(20)),
  file(`${AT}/Projektblatt Lindengasse 12.docx`, 84_000, ago(400)),
  file(`${AT}/Raumbuch_2026-11.xlsx`, 312_000, ago(200)),
]
export const PLANS: ServerEntry[] = [
  folder(`${AT}/02 Pläne/_alt`, 604, ago(2_000)),
  file(`${AT}/02 Pläne/EP_Grundriss_EG_1-100_Index-C.pdf`, 4_812_000, ago(72)),
  file(`${AT}/02 Pläne/EP_Grundriss_OG1_1-100_Index-C.pdf`, 4_655_000, ago(72)),
  file(`${AT}/02 Pläne/EP_Schnitt_A-A_1-100_Index-D.pdf`, 3_120_000, ago(3)),
  file(`${AT}/02 Pläne/EP_Schnitt_A-A_1-100_Index-C.pdf`, 3_090_000, ago(300)),
  file(`${AT}/02 Pläne/Lindengasse_Einreichung.dwg`, 18_400_000, ago(5)),
  file(`${AT}/02 Pläne/Scan_Bestandsplan_1961.tif`, 41_000_000, ago(60_000)),
]

const filed = (at: number, newer: boolean): Pick<ServerEntry, 'in_project'> => ({ in_project: { document_id: `document-${at}`, newer } })
/** The same plans where one is in the project, and another has moved on since it was filed. */
export const PLANS_PARTLY_FILED: ServerEntry[] = PLANS.map((entry, at) => (at === 1 ? { ...entry, ...filed(1, false) } : at === 3 ? { ...entry, ...filed(3, true) } : entry))

export const listing = (entries: ServerEntry[], more: Partial<ServerListing> = {}): ServerListing => ({
  entries,
  total: entries.length,
  complete: true,
  next_offset: null,
  ...more,
})

export function copyRun(over: Partial<KeepRunView> = {}): KeepRunView {
  const files = over.files ?? []
  const counted = (status: KeptStatus): number => files.filter((one) => one.status === status).length
  const counts = { kept: counted('kept'), new_version: counted('new_version'), already_there: counted('already_there'), name_taken: counted('name_taken'), failed: counted('failed') }
  return { id: 'copy-run', status: 'copying', folder: null, total: 0, done: 0, counts, left: 0, problem: null, startedAt: ago(0), files, ...over }
}
