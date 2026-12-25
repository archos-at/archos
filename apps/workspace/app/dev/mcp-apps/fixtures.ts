import type { McpUiStyles } from '@modelcontextprotocol/ext-apps'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { AGENT_KIND } from '@/lib/agent-kind'

const BASE = {
  projectId: '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f',
  status: 'proposed' as const,
  proposedByKind: AGENT_KIND,
  onBehalfOf: 'user_anna',
  onBehalfOfName: 'Anna Berger',
  originConversationId: null,
  originMessageId: null,
  createdAt: '2026-10-27T09:12:00.000Z',
  decidedBy: null,
  decidedByName: null,
  decidedAt: null,
  results: null,
  canDecide: true,
}

export const OPERATION_PROPOSAL: ProposedChangeView = {
  ...BASE,
  id: '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c',
  kind: 'operation',
  payload: {
    operation: 'folder-rename',
    summary: 'Rename the folder „Pläne alt“ to „Archiv 2025“ in Wohnhaus Lindengasse',
    input: { params: { id: '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f', folderId: 'f-118' }, body: { name: 'Archiv 2025' } },
  },
  targets: [
    { type: 'project', id: '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f', name: 'Wohnhaus Lindengasse' },
    { type: 'folder', id: 'f-118', name: 'Pläne alt' },
  ],
}

export const FILE_PROPOSAL: ProposedChangeView = {
  ...BASE,
  id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  kind: 'file_operation',
  payload: {
    operation: 'move',
    operations: [
      { document: 'Grundriss EG.pdf', source: 'project', current: 'Nachweise', target_folder: 'Einreichung/Grundrisse' },
      { document: 'Schnitt A-A (Revision 3).pdf', source: 'project', current: 'Nachweise', target_folder: 'Einreichung/Schnitte' },
    ],
    note: 'Both were uploaded to „Nachweise“ by mistake.',
  },
}

export const READ_ONLY_PROPOSAL: ProposedChangeView = { ...OPERATION_PROPOSAL, id: '9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', canDecide: false }

export const HOST_STYLES: McpUiStyles = {
  '--color-background-primary': 'light-dark(#ffffff, #262624)',
  '--color-background-secondary': 'light-dark(#f5f4ed, #30302e)',
  '--color-background-tertiary': 'light-dark(#f0eee6, #1f1e1d)',
  '--color-background-inverse': 'light-dark(#141413, #faf9f5)',
  '--color-text-primary': 'light-dark(#141413, #faf9f5)',
  '--color-text-secondary': 'light-dark(#5e5d59, #c2c0b6)',
  '--color-text-tertiary': 'light-dark(#87867f, #9c9a92)',
  '--color-text-inverse': 'light-dark(#faf9f5, #141413)',
  '--color-text-danger': 'light-dark(#b53333, #ff8f8f)',
  '--color-border-primary': 'light-dark(rgba(31,30,29,0.15), rgba(222,220,209,0.15))',
  '--color-border-secondary': 'light-dark(rgba(31,30,29,0.3), rgba(222,220,209,0.3))',
  '--color-ring-primary': 'light-dark(#2c84db, #5aa9f3)',
  '--font-sans': "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  '--border-radius-lg': '10px',
} as McpUiStyles

export const COMPARE = {
  newer: 'b1c2d3e4-5f60-4a7b-8c9d-0e1f2a3b4c5d',
  older: 'a0b1c2d3-4e5f-4a6b-9c8d-1e2f3a4b5c6d',
  result: {
    older_name: 'Grundriss OG1 Index B.pdf',
    newer_name: 'Grundriss OG1 Index C.pdf',
    method: 'geometry',
    alignment: [1, 0, 0, 1, 0.0149, 0],
    summary: ['3 changes on page 1.'],
    regions: [
      { page: 1, x: 0.578, y: 0.152, w: 0.016, h: 0.300, label: 'New wall between kitchen and bathroom' },
      { page: 1, x: 0.499, y: 0.440, w: 0.065, h: 0.112, label: 'New door to the kitchen, 0.80 m wide' },
      { page: 1, x: 0.175, y: 0.764, w: 0.149, h: 0.034, label: 'Window in the living room widened from 2.10 m to 3.20 m' },
    ],
  },
}

export const LETTER = 'c2d3e4f5-6071-4b8c-9d0e-1f2a3b4c5d6e'

export const LETTER_QUOTE = 'Die nutzbare Laufbreite beträgt mindestens 1,20 m, gemessen zwischen den Handläufen.'
export const LETTER_PLACE = [{ box: [0.133, 0.424, 0.78, 0.447] }, { box: [0.133, 0.448, 0.425, 0.471] }]

export const CHECKED_ANSWER = {
  state: 'completed',
  author: 'assistant',
  question: 'Wie breit muss die Haupttreppe in Haus B sein?',
  answer: {
    text: 'Das Brandschutzkonzept verlangt **1,20 m** nutzbare Laufbreite [1]. Einengungen sind bis 10 cm erlaubt [2].',
    sources: [
      { numbers: [1], documentId: LETTER, storedDocumentId: LETTER, kind: 'project', name: 'Brandschutzkonzept Haus B.pdf', page: 3, quote: LETTER_QUOTE, verdict: 'verbatim', regions: LETTER_PLACE, url: 'https://app.example.test/passage/3' },
      { numbers: [2], documentId: LETTER, storedDocumentId: LETTER, kind: 'project', name: 'Brandschutzkonzept Haus B.pdf', page: 3, quote: 'Einengungen bis 10 cm sind zulässig.', verdict: 'absent', url: 'https://app.example.test/passage/3' },
    ],
  },
}

export const ANSWERED_ASK = {
  id: '6e7f8a9b-0c1d-4e2f-8a3b-4c5d6e7f8a9b',
  state: 'completed',
  url: 'https://app.example.test/chat/6e7f8a9b',
  question: 'Ist die Treppe in Haus B als Haupttreppe zulässig?',
  answer: {
    text: [
      '**Nein, nicht in der geplanten Breite.** Die nutzbare Laufbreite muss mindestens 1,20 m betragen [1], so fordert es auch das Brandschutzkonzept [2]. Im Plan sind es 1,10 m [3].',
      'Was zu tun ist:\n\n- Den Lauf um 10 cm verbreitern oder den zweiten Handlauf in die Wand legen [2].\n- Die Türe zum Stiegenhaus so setzen, dass sie nicht in den Lauf aufschlägt.',
      '## Quellen\n\n[1] OIB-Richtlinie 4, Pkt. 2.4.3\n[2] Brandschutzkonzept Haus B.pdf, S. 3\n[3] Grundriss OG1 Index C.pdf, S. 1',
    ].join('\n\n'),
    doubts: [{ statement: 'Die Türe zum Stiegenhaus schlägt in den Lauf auf.', reason: 'Der Plan zeigt die Türe, aber keine Quelle nennt ihre Aufschlagrichtung.' }],
    confidence: { level: 'medium', reason: 'Die Laufbreite ist aus dem Plan abgelesen, nicht vor Ort gemessen.' },
    sources: [
      { kind: 'building_law', name: 'OIB-Richtlinie 4', clause: 'Pkt. 2.4.3', page: 6, url: 'https://app.example.test/passage/1', numbers: [1], quote: 'Die nutzbare Breite von Haupttreppen hat mindestens 1,20 m zu betragen.', citation: 'OIB-Richtlinie 4, Pkt. 2.4.3, S. 6', binding: 'Verbindlich in Wien' },
      { kind: 'project', storedDocumentId: COMPARE.newer, name: 'Grundriss OG1 Index C.pdf', page: 1, numbers: [3], regions: [{ box: [0.14, 0.75, 0.33, 0.87] }], url: 'https://app.example.test/passage/2' },
      { kind: 'project', storedDocumentId: LETTER, name: 'Brandschutzkonzept Haus B.pdf', page: 3, numbers: [2], quote: LETTER_QUOTE, url: 'https://app.example.test/passage/3' },
    ],
    drawnCards: [
      {
        type: 'stair_diagram',
        title: 'Treppenlauf Haus B',
        riser_count: 17,
        riser_height: { label: 'Steigung', value: 17.6, required: 18, unit: 'cm', comparator: '<=', status: 'pass' },
        tread_depth: { label: 'Auftritt', value: 28, required: 28, unit: 'cm', comparator: '>=', status: 'pass' },
        width: { label: 'Nutzbare Laufbreite', value: 110, required: 120, unit: 'cm', comparator: '>=', status: 'fail' },
        reference: { document: 'OIB-Richtlinie 4', section: 'Pkt. 2.4.3', edition: 'Ausgabe Mai 2023' },
      },
    ],
  },
}

const point = (number: number, fields: object) => ({
  id: `00000000-0000-4000-8000-00000000000${number}`,
  documentId: COMPARE.newer,
  documentName: 'Grundriss OG1 Index C.pdf',
  number,
  page: 1,
  w: null,
  h: null,
  title: null,
  assigneeName: null,
  dueOn: null,
  canEdit: true,
  status: 'open',
  ...fields,
})

export const OPEN_POINTS = [
  point(1, { x: 0.633, y: 0.440, w: 0.065, h: 0.112, body: 'Türbreite Bad auf 90 cm ändern, barrierefrei.', assigneeName: 'Anna Berger', dueOn: '2026-12-10' }),
  point(2, { x: 0.416, y: 0.700, body: 'Brandabschnitt zum Stiegenhaus: Tür als EI2 30-C kennzeichnen.', title: 'Brandschutz', status: 'proposed' }),
  point(3, { x: 0.319, y: 0.300, body: 'Lichte Raumhöhe im Wohnraum eintragen.', assigneeName: 'Jonas Mayr', dueOn: '2027-01-15' }),
  point(4, { x: 0.248, y: 0.850, body: 'Maßkette an der Südfassade nachziehen.', status: 'resolved' }),
]

export const OPEN_ISSUES = [
  { id: 'i-1', number: 1, body: 'Auflagen aus dem Bescheid mit der Bauherrschaft klären.', status: 'open', assigneeName: 'Anna Berger', dueOn: '2027-01-20', url: 'https://app.example.test/issue/1' },
]

const folder = (id: string, name: string, parentId: string | null, access = 'write') => ({ id, name, parentId, access })

export const PROJECT_FOLDERS = {
  rootAccess: 'write',
  folders: [
    folder('f-1', 'Einreichung', null),
    folder('f-2', 'Grundrisse', 'f-1'),
    folder('f-3', 'Schnitte', 'f-1'),
    folder('f-4', 'Verträge', null, 'read'),
  ],
}
