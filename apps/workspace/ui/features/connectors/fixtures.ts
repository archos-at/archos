import type { ConnectorDirectory, ConnectorList, ConnectorToolView, ConnectorView, DirectoryEntry } from '@/lib/connectors/wire'

const picture = (shapes: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${shapes}</svg>`)}`

const SCHEDULE_PICTURE = picture(
  '<rect x="2" y="5" width="16" height="6" rx="2" fill="#2f6fde"/><rect x="8" y="13" width="18" height="6" rx="2" fill="#f0a020"/><rect x="16" y="21" width="14" height="6" rx="2" fill="#1f9d6b"/>',
)
const NOTES_PICTURE = picture(
  '<path d="M7 2h14l6 6v22H7z" fill="#222"/><path d="M21 2v6h6z" fill="#999"/><path d="M11 14h12M11 19h12M11 24h7" stroke="#fff" stroke-width="2"/>',
)
const SURVEYING_PICTURE = picture(
  '<rect width="32" height="32" rx="6" fill="#b3341f"/><path d="M16 6 26 25H6z" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><circle cx="16" cy="19" r="2.5" fill="#fff"/>',
)

const tool = (name: string, title: string | null, description: string, more: Partial<ConnectorToolView> = {}): ConnectorToolView => ({
  name,
  title,
  description,
  group: 'read',
  changes: false,
  overwrites: false,
  setting: 'allow',
  ...more,
})

const writes = { group: 'write', changes: true, setting: 'approval' } as const

const SCHEDULE_TOOLS: ConnectorToolView[] = [
  tool('show_schedule', 'Bauzeitplan anzeigen', 'Zeigt den Zeitplan eines Projekts als Balkenplan im Chat.', { group: 'interactive' }),
  tool('search_tasks', 'Vorgänge suchen', 'Findet Vorgänge nach Name, Gewerk oder Zeitraum.\nLiefert höchstens 50 auf einmal.'),
  tool('get_task', 'Vorgang lesen', 'Liest einen Vorgang mit Beginn, Ende, Gewerk und Vorgängern.'),
  tool('list_milestones', 'Meilensteine auflisten', 'Listet alle Meilensteine eines Projekts mit Datum.'),
  tool('create_task', 'Vorgang anlegen', 'Legt einen Vorgang im Zeitplan an.', writes),
  tool('move_task', 'Vorgang verschieben', 'Verschiebt einen Vorgang und alle, die von ihm abhängen.', { ...writes, overwrites: true, setting: 'ask' }),
  tool('delete_task', 'Vorgang löschen', 'Löscht einen Vorgang endgültig.', { ...writes, overwrites: true, setting: 'blocked' }),
]

const NOTE_TOOLS: ConnectorToolView[] = [
  tool('search', 'Notizen suchen', 'Durchsucht alle Notizen, die Ihr Konto sieht.'),
  tool('fetch', 'Notiz lesen', 'Liest eine Notiz im Volltext.'),
  tool('create_note', null, 'Creates a note in the given notebook.', writes),
  tool('update_note', null, 'Replaces the text of a note.', { ...writes, overwrites: true }),
]

const connector = (id: string, name: string, url: string, more: Partial<ConnectorView> = {}): ConnectorView => ({
  id,
  name,
  icon: null,
  url,
  forOffice: false,
  signIn: 'automatic',
  status: 'signed_in',
  mayRemove: true,
  paused: false,
  toolsReadAt: '2026-12-22T09:12:00.000Z',
  tools: [],
  ...more,
})

export const CONNECTOR_IDS = {
  schedule: '5f0a4c88-0000-4000-8000-0000000000c1',
  notes: '5f0a4c88-0000-4000-8000-0000000000c2',
  materials: '5f0a4c88-0000-4000-8000-0000000000c3',
  surveying: '5f0a4c88-0000-4000-8000-0000000000c4',
} as const

export const CONNECTOR_FIXTURES = {
  schedule: connector(CONNECTOR_IDS.schedule, 'Bauzeitplan', 'https://mcp.zeitplan.example/mcp', { icon: SCHEDULE_PICTURE, tools: SCHEDULE_TOOLS }),
  notes: connector(CONNECTOR_IDS.notes, 'Notizbuch', 'https://notizen.example/mcp', { icon: NOTES_PICTURE, status: 'expired', tools: NOTE_TOOLS }),
  materials: connector(CONNECTOR_IDS.materials, 'Materialdatenbank', 'https://material.example/api/mcp', {
    forOffice: true,
    signIn: 'key',
    status: 'signed_out',
    mayRemove: false,
    toolsReadAt: null,
  }),
  surveying: connector(CONNECTOR_IDS.surveying, 'Vermessung', 'https://vermessung.example/mcp', {
    icon: SURVEYING_PICTURE,
    forOffice: true,
    mayRemove: false,
    tools: NOTE_TOOLS,
  }),
} as const satisfies Record<string, ConnectorView>

export function connectorListFixture(more: Partial<ConnectorList> = {}): ConnectorList {
  return { connectors: Object.values(CONNECTOR_FIXTURES), mayAddOwn: true, mayAddForOffice: true, ...more }
}

const entry = (title: string, domain: string, description: string, icon: string, more: Partial<DirectoryEntry> = {}): DirectoryEntry => ({
  id: `${domain.split('.').reverse().join('.')}/mcp`,
  title,
  description,
  domain,
  url: `https://mcp.${domain}/mcp`,
  signIn: 'automatic',
  icon,
  connectorId: null,
  ...more,
})

const NO_PICTURE = '/api/connectors/directory/none/icon'

export const DIRECTORY_ENTRIES: readonly DirectoryEntry[] = [
  entry('Bauzeitplan', 'zeitplan.example', 'Zeitpläne lesen, Vorgänge verschieben und Meilensteine im Blick behalten.', SCHEDULE_PICTURE, {
    connectorId: CONNECTOR_IDS.schedule,
  }),
  entry(
    'Planfach',
    'planfach.example',
    'Find drawings by number or revision, read their transmittals and see who has received which index of a sheet.',
    picture('<path d="M5 3h14l8 8v18H5z" fill="#2456a6"/><path d="M19 3l8 8h-8z" fill="#9dbcf0"/><path d="M10 17h12M10 22h8" stroke="#fff" stroke-width="2"/>'),
  ),
  entry(
    'Kostenblatt',
    'kostenblatt.example',
    'Kostenschätzungen und Angebote nach Gewerken vergleichen.',
    picture('<rect x="3" y="3" width="26" height="26" rx="6" fill="#0f7a5a"/><path d="M9 22v-6M16 22V10M23 22v-9" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'),
    { signIn: 'key' },
  ),
  entry(
    'Terminbrett',
    'terminbrett.example',
    'Search meetings, propose times that suit everybody and write the minutes back to the invitation.',
    picture('<rect x="3" y="5" width="26" height="24" rx="4" fill="#d9482b"/><rect x="6" y="12" width="20" height="14" rx="2" fill="#fff"/><circle cx="21" cy="21" r="3" fill="#d9482b"/>'),
  ),
  entry('Materialarchiv', 'materialarchiv.example', 'Technical data sheets and environmental declarations for building products.', NO_PICTURE),
  entry(
    'Lichtgang',
    'lichtgang.example',
    'Sonnenstand und Verschattung für eine Adresse, ein Datum und eine Uhrzeit.',
    picture('<circle cx="16" cy="16" r="7" fill="#f2b01e"/><path d="M16 2v5M16 25v5M2 16h5M25 16h5M6 6l4 4M22 22l4 4M26 6l-4 4M10 22l-4 4" stroke="#f2b01e" stroke-width="2.5" stroke-linecap="round"/>'),
  ),
  entry(
    'Aufgabenleiste',
    'aufgabenleiste.example',
    'Create, assign and close tasks, and read the discussion on each of them.',
    picture('<circle cx="16" cy="16" r="13" fill="#6b3fd4"/><path d="M10 16.5l4 4 8-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'),
  ),
  entry(
    'Geländemodell der Vermessungsgemeinschaft Oberes Tal',
    'gelaende.vermessungsgemeinschaft-oberes-tal.example',
    'Höhen, Schnitte und Punktwolken.',
    picture('<path d="M2 26l8-14 6 9 5-7 9 12z" fill="#4a7c3a"/><circle cx="23" cy="8" r="3" fill="#c9a227"/>'),
  ),
  entry(
    'Fotoablage',
    'fotoablage.example',
    'Site photos by date, place and trade, with the notes that were taken on site.',
    picture('<rect x="2" y="7" width="28" height="20" rx="4" fill="#1d2430"/><circle cx="16" cy="17" r="6" fill="#7fd0e8"/><circle cx="25" cy="11.5" r="1.5" fill="#fff"/>'),
  ),
  entry(
    'Raumbuch',
    'raumbuch.example',
    'Räume mit Flächen, Oberflächen und Ausstattung lesen und fortschreiben.',
    picture('<path d="M4 4h24v24H4z" fill="none" stroke="#b03a6a" stroke-width="3"/><path d="M16 4v12M4 16h14M22 16h6" stroke="#b03a6a" stroke-width="3"/>'),
  ),
  entry('Wetterfenster', 'wetterfenster.example', 'Forecasts for frost, wind and rain on a building site.', NO_PICTURE),
  entry(
    'Mängelheft',
    'maengelheft.example',
    'Defects with photos, deadlines and the company that has to fix them.',
    picture('<path d="M16 3l14 25H2z" fill="#e07b1a"/><path d="M16 12v8M16 23.5v.5" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'),
  ),
]

export function directoryFixture(more: Partial<ConnectorDirectory> = {}): ConnectorDirectory {
  return { entries: [...DIRECTORY_ENTRIES], more: false, readAt: '2026-12-23T04:00:00.000Z', ...more }
}
