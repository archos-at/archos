import type { McpUiStyles } from '@modelcontextprotocol/ext-apps'
import type { AskView } from '@/lib/agent-asks/ask-wire'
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

const ASK_PROJECT = '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f'
const ASK_THREAD = 's_11111111_1111_4111_8111_111111111111'
const IN_APP = `https://app.example.test/app/projects/${ASK_PROJECT}/chat?session=${ASK_THREAD}`

const ASK_BASE: AskView = {
  id: '2b5c8d1e-3f4a-4b6c-8d7e-9f0a1b2c3d4e',
  conversationId: ASK_THREAD,
  projectId: ASK_PROJECT,
  state: 'working',
  question: 'Welche Feuerwiderstandsklasse brauchen die Wände des Treppenhauses?',
  reason: null,
  answer: null,
  documents: [],
  createdAt: '2026-12-09T09:00:00.000Z',
  updatedAt: '2026-12-09T09:00:05.000Z',
  endedAt: null,
  pollAfterSeconds: 5,
}

export const WORKING_ASK: AskView & { url: string } = { ...ASK_BASE, url: IN_APP }

export const ANSWERED_ASK: AskView & { url: string } = {
  ...ASK_BASE,
  url: IN_APP,
  state: 'completed',
  endedAt: '2026-12-09T09:00:40.000Z',
  pollAfterSeconds: null,
  answer: {
    messageId: 'm-1',
    text: [
      '**REI 90 und A2.** Das Wohnhaus Lindengasse ist Gebäudeklasse 4 (Steckbrief), und für Treppenhäuser in Gebäudeklasse 4 verlangt die OIB-Richtlinie 2 Wände in REI 90 aus Baustoffen der Klasse A2 [1].',
      '',
      '- Der Fluchtweg im 3. OG ist laut Brandschutzkonzept 38 m lang, also unter den 40 m [2].',
      '- Ob Wien die Ausgabe 2023 für verbindlich erklärt hat, ist offen (citation not verified).',
      '',
      '| Bauteil | Soll | Fundstelle |',
      '|---|---|---|',
      '| Treppenhauswände | REI 90, A2 | [1] |',
      '| Fluchtweglänge | ≤ 40 m | [2] |',
      '',
      '## Sources',
      '',
      `[1] OIB-Richtlinie 2 (2023), Pkt. 5.1.1 — ${IN_APP}&cite=a`,
      `[2] Brandschutzkonzept, S. 4 — ${IN_APP}&cite=b`,
    ].join('\n'),
    sources: [
      {
        documentId: 'oib-2',
        name: 'OIB-Richtlinie 2',
        number: 1,
        page: 12,
        clause: '5.1.1',
        kind: 'building_law',
        url: `${IN_APP}&cite=a`,
        citation: 'OIB-Richtlinie 2 (2023), Pkt. 5.1.1',
        excerpt: 'Wände von Treppenhäusern müssen in Gebäudeklasse 4 REI 90 und A2 entsprechen.',
      },
      {
        documentId: 'col_p:Brandschutzkonzept.pdf',
        name: 'Brandschutzkonzept',
        number: 2,
        page: 4,
        kind: 'project',
        url: `${IN_APP}&cite=b`,
        citation: 'Brandschutzkonzept, S. 4',
        excerpt: 'Die maximale Fluchtweglänge im 3. Obergeschoß beträgt 38 m.',
      },
    ],
    confidence: { level: 'medium', reason: 'Die Verbindlichkeit der Ausgabe 2023 in Wien ist nicht belegt.', cappedReason: 'law_unsettled' },
  },
}
