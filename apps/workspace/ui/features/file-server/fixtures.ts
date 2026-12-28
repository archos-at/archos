import type { ServerEntry, ServerListing } from '@/adapters/api/file-server-client'
import type { FileServerInstaller, FileServerPlatform, FileServersView, FileServerView, FolderToLink, LinkedFolder } from '@/lib/file-server/wire'

const HOUR = 3_600_000
export const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString()

const VERSION = '0.1.0.148'
const installer = (system: FileServerPlatform, script: string): FileServerInstaller => ({
  system,
  version: VERSION,
  href: `/api/file-server/installer/${system}`,
  script: { url: `https://downloads.example.com/file-server/${VERSION}/${script}`, sha256: '5c'.repeat(32) },
})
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
  connectedAt: ago(1),
  lastSeenAt: ago(0),
  folders: [
    { name: 'Projekte', saves: true, problem: null },
    { name: 'Archiv', saves: false, problem: null },
  ],
  reading: { files: 48_210, read: 31_990, withoutText: 2_204, waiting: 16_220 },
  links: [],
  ...more,
})

export const serversFixture = (...servers: FileServerView[]): FileServersView => ({ servers, installers: INSTALLERS })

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
  ...more,
})

const likely = (id: string, score: number): FolderToLink['likely'][number] => ({
  projectId: id,
  projectName: PROJECTS.find((project) => project.id === id)?.name ?? id,
  score,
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

export const listing = (entries: ServerEntry[], more: Partial<ServerListing> = {}): ServerListing => ({
  entries,
  total: entries.length,
  complete: true,
  next_offset: null,
  ...more,
})
