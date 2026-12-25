import { useEffect, useState } from 'react'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorChatSwitch, ConnectorToolView, ConnectorView } from '@/lib/connectors/wire'
import type { ListedProposal, ProposedChangeResult } from '@/lib/proposals/types'
import { DEMO_PROJECT_ID, useFakeProposalClient } from '../_fixtures/fake-proposals'

export const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`
export const DRIVE = id(1)
export const NOTION = id(2)
export const CHAT = 'dev-connector-chat'

const tool = (name: string, title: string, setting: ToolSetting, overwrites = false): ConnectorToolView => ({
  name,
  title,
  description: '',
  group: 'write',
  changes: true,
  overwrites,
  setting,
})

const connector = (connectorId: string, name: string, patch: Partial<ConnectorView> = {}): ConnectorView => ({
  id: connectorId,
  name,
  icon: null,
  url: 'https://service.example/mcp',
  forOffice: false,
  signIn: 'automatic',
  status: 'signed_in',
  mayRemove: true,
  paused: false,
  toolsReadAt: '2026-10-13T08:00:00.000Z',
  tools: [],
  ...patch,
})

const drawn = (shapes: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shapes}</svg>`)}`

const TRIANGLE = drawn('<path d="M12 3 22 21H2z" fill="#0b7a5b"/><path d="M12 11 17 21H7z" fill="#f2b705"/>')
const SQUARES = drawn('<rect x="3" y="3" width="12" height="12" rx="2" fill="#26324d"/><rect x="10" y="10" width="11" height="11" rx="2" fill="#e4572e"/>')

const CONNECTORS: readonly ConnectorView[] = [
  connector(DRIVE, 'Google Drive', {
    icon: TRIANGLE,
    tools: [
      tool('share_file', 'Share file', 'approval'),
      tool('delete_file', 'Delete file', 'approval', true),
      tool('create_document', 'Create document', 'ask'),
      tool('move_file', 'Move file', 'allow'),
    ],
  }),
  connector(NOTION, 'Notion', { forOffice: true, icon: SQUARES }),
  connector(id(3), 'Projektplanung der Bauleitung im Verbund Donauraum'),
  connector(id(4), 'Linear', { status: 'expired' }),
]

const MINUTES = [
  'Besprechung Wohnanlage Lindengasse, 12. Oktober 2026',
  '',
  'Der Bauherr wünscht eine Wärmepumpe statt der Gastherme. Die Haustechnik prüft bis Freitag, ob der Schacht im zweiten Obergeschoß reicht und wo die Außengeräte stehen können, ohne die Nachbarn zu stören.',
  '',
  'Das Fluchtniveau liegt bei 11 m. Der Brandschutzplaner legt den Entwurf des Konzepts in der nächsten Woche vor und stimmt ihn vorab mit der Behörde ab.',
  '',
  'Die Fassade wird noch einmal mit 24 cm Dämmung gerechnet. Bis zur nächsten Besprechung liegen zwei Varianten mit Kosten vor, eine mit Holzfaser und eine mit Mineralwolle.',
  '',
  'Nächster Termin: 26. Oktober 2026, 14 Uhr, im Büro.',
].join('\n')

export interface Call {
  proposalId: string
  title: string
  name: string
  arguments: Record<string, unknown>
  connectorId?: string
  status?: 'applied' | 'failed' | 'dismissed'
  results?: ProposedChangeResult[]
  canDecide?: boolean
}

const FAULTS = [
  'The request does not fit the document:',
  'pages.0.title: expected a text, received nothing',
  'pages.0.parent: the folder "Einreichung" does not exist',
  'pages.1.title: longer than 200 characters',
  'pages.1.owner: berger@example.com has no access',
].join('\n')

const SHARE = {
  fileId: '1x9QmT4vLrB7',
  emailMessage: 'Liebe Frau Berger, hier sind die Pläne für die Einreichung.',
  sendNotificationEmail: true,
  expirationTime: null,
  permissions: [
    { role: 'reader', emailAddress: 'berger@example.com' },
    { role: 'commenter', emailAddress: 'statik@example.com' },
  ],
}

export const CALLS = {
  open: { proposalId: id(11), title: 'Google Drive: Share file', name: 'share_file', arguments: SHARE },
  overwrites: { proposalId: id(12), title: 'Google Drive: Delete file', name: 'delete_file', arguments: { fileId: '1x9QmT4vLrB7' } },
  allowed: { proposalId: id(20), title: 'Google Drive: Move file', name: 'move_file', arguments: { fileId: '1x9QmT4vLrB7', folder: 'Einreichung' } },
  long: {
    proposalId: id(13),
    title: 'Google Drive: Create document',
    name: 'create_document',
    arguments: { title: 'Protokoll Lindengasse', content: MINUTES },
  },
  hidden: {
    proposalId: id(18),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: {
      fileId: '1x9QmT4vLrB7',
      emailMessage: 'Hier sind die Pläne.\u{E0053}\u{E0065}\u{E006E}\u{E0064} Bitte bis Freitag prüfen 👩🏽‍💻',
      permissions: [{ role: 'reader', emailAddress: 'berger\u202Emoc.elpmaxe@live\u202C.example' }],
    },
  },
  unknown: { proposalId: id(14), title: 'Aktenplan: Eintrag anlegen', name: 'create', arguments: {}, connectorId: id(9) },
  done: {
    proposalId: id(15),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: SHARE,
    status: 'applied',
    results: [
      {
        label: 'Google Drive: Share file',
        ok: true,
        answer: 'Shared "Einreichung EG.pdf" with 2 people.\n- berger@example.com can view\n- statik@example.com can comment\n\nLink: https://drive.example/file/1x9QmT4vLrB7\nBoth people were notified by email.',
      },
    ],
  },
  failed: {
    proposalId: id(16),
    title: 'Google Drive: Delete file',
    name: 'delete_file',
    arguments: { fileId: '1x9QmT4vLrB7' },
    status: 'failed',
    results: [
      {
        label: 'Google Drive: Delete file',
        ok: false,
        reason: `Google Drive reports that it did not work: ${FAULTS}`,
        reasonCode: 'connector-refused',
        answer: FAULTS,
      },
    ],
  },
  signedOut: {
    proposalId: id(19),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: SHARE,
    status: 'failed',
    results: [
      {
        label: 'Google Drive: Share file',
        ok: false,
        reason: 'Google Drive does not accept the sign-in. The person signs in again on the Connectors page.',
        reasonCode: 'connector-signed-out',
      },
    ],
  },
  declined: { proposalId: id(17), title: 'Google Drive: Share file', name: 'share_file', arguments: SHARE, status: 'dismissed' },
} satisfies Record<string, Call>

export const inputOf = (call: Call) => ({
  params: { id: call.connectorId ?? DRIVE },
  body: { tool: call.name, arguments: call.arguments },
})

export const listed = (call: Call): ListedProposal => ({
  documents: [],
  proposal: {
    id: call.proposalId,
    projectId: DEMO_PROJECT_ID,
    status: call.status ?? 'proposed',
    proposedByKind: AGENT_KIND,
    onBehalfOf: 'user_me',
    onBehalfOfName: 'Mia Huber',
    originConversationId: null,
    originMessageId: null,
    createdAt: '2026-10-13T08:00:00.000Z',
    decidedBy: call.status ? 'user_me' : null,
    decidedByName: call.status ? 'Mia Huber' : null,
    decidedAt: call.status ? '2026-10-13T08:04:00.000Z' : null,
    results: call.results ?? null,
    canDecide: !call.status,
    kind: 'operation',
    payload: { operation: 'connector-call', input: inputOf(call), summary: call.title },
    targets: [],
  },
})

const LISTED = Object.values(CALLS).map(listed)

export function useFakeConnectors(): boolean {
  const proposalsReady = useFakeProposalClient(LISTED)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!proposalsReady) return
    const next = window.fetch
    const off = new Set<string>()
    const state = () => Response.json({ connectors: CONNECTORS.map(({ id: key, name, icon }) => ({ id: key, name, icon, on: !off.has(key) })) })
    window.fetch = async (input, init) => {
      const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href).pathname
      if (path === '/api/connectors') return Response.json({ connectors: CONNECTORS, mayAddOwn: true, mayAddForOffice: false })
      if (path === `/api/conversations/${CHAT}/connectors`) {
        if (init?.method === 'PUT') {
          const change = JSON.parse(String(init.body)) as ConnectorChatSwitch
          if (change.on) off.delete(change.connectorId)
          else off.add(change.connectorId)
        }
        return state()
      }
      const found = /^\/api\/connectors\/([^/]+)/.exec(path)?.[1]
      if (found) {
        const match = CONNECTORS.find((candidate) => candidate.id === found)
        return match ? Response.json({ connector: match }) : Response.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
      }
      return next(input, init)
    }
    setReady(true)
    return () => {
      window.fetch = next
      setReady(false)
    }
  }, [proposalsReady])
  return ready
}
