import { DECISION_OPERATIONS } from '@/lib/project-decisions/operations'
import type { NamedDecision } from '@/lib/project-decisions/wire'
import type { ListedProposal, ProposedChangeView } from '@/lib/proposals/types'
import { AGENT_KIND } from '@/lib/agent-kind'

const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`
const PROJECT_ID = id(90)
const COLLEAGUE = 'user_anna'
const SHEET = id(82)

export const DECISION_DEMO = {
  record: id(1),
  recordForColleague: id(2),
  correct: id(3),
  replaces: id(4),
  answer: id(5),
  moved: id(6),
  unreadable: id(7),
  decide: id(8),
  attach: id(9),
} as const

const decision = (n: number, patch: Partial<NamedDecision> & Pick<NamedDecision, 'statement'>): NamedDecision => ({
  id: id(50 + n),
  number: n,
  question: null,
  standing: 'confirmed',
  folder: null,
  appliesTo: null,
  internal: false,
  readByNames: null,
  askedName: null,
  createdByName: 'Mia Huber',
  questionByName: null,
  alongside: [],
  beside: [],
  saidOver: null,
  confirmedByName: null,
  reason: null,
  decidedByName: 'Fam. Lindner',
  decidedOn: '2026-10-06',
  withoutProof: true,
  replaces: [],
  sources: [],
  revision: 1,
  ...patch,
})

const CLINKER = decision(4, { statement: 'Die Fassade wird mit Klinker verkleidet.', folder: 'Fassade' })
const BASE = decision(6, { statement: 'Der Sockel wird in Faserzement verkleidet.', folder: 'Fassade' })
const attached = (n: number, patch: Partial<NamedDecision['sources'][number]>): NamedDecision['sources'][number] => ({
  id: id(70 + n),
  label: null,
  quote: null,
  documentName: null,
  documentId: null,
  kind: 'file',
  state: 'here',
  changedAt: null,
  versionId: null,
  addedByName: 'Mia Huber',
  addedAt: '2026-10-12T09:00:00.000Z',
  mayTakeOff: true,
  ...patch,
})
const TIMBER = decision(7, {
  statement: 'Die Fassade wird mit Lärche verkleidet.',
  folder: 'Fassade',
  standing: 'unconfirmed',
  internal: true, readByNames: ['Mia Huber', 'Anna Berger'],
  withoutProof: false,
  revision: 2,
  alongside: [
    { decisionId: id(55), number: 5, statement: 'Das Hofgebäude wird verputzt.', folder: 'Fassade', appliesTo: 'Hofgebäude' },
    { decisionId: BASE.id, number: 6, statement: BASE.statement, folder: 'Fassade', appliesTo: null },
  ],
  replaces: [{ decisionId: CLINKER.id, number: 4, statement: CLINKER.statement, confirmed: true, holds: true }],
  sources: [
    attached(1, { documentName: 'Fassadenansicht Süd.pdf', documentId: id(81), state: 'changed', changedAt: '2026-10-12T15:00:00.000Z' }),
    attached(2, { kind: null, state: 'no-access', mayTakeOff: false }),
  ],
})
const HEATING = decision(8, {
  statement: 'Geheizt wird mit einer Wärmepumpe.',
  standing: 'unconfirmed',
  question: 'Womit wird geheizt?',
  decidedByName: 'Anna Berger',
  withoutProof: false,
  decidedOn: null,
})
const ROOF = decision(9, { statement: 'Wird das Dach begrünt?', standing: 'open', decidedByName: null, withoutProof: false, decidedOn: null })

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

const proposal = (
  proposalId: string,
  operation: string,
  input: { decisionId?: string; body: Record<string, unknown> },
  decisions: NamedDecision[]
): OperationProposal => ({
  id: proposalId,
  projectId: PROJECT_ID,
  status: 'proposed',
  proposedByKind: AGENT_KIND,
  onBehalfOf: 'user_me',
  onBehalfOfName: 'Mia Huber',
  originConversationId: null,
  originMessageId: null,
  createdAt: '2026-10-13T08:00:00.000Z',
  decidedBy: null,
  decidedByName: null,
  decidedAt: null,
  results: null,
  canDecide: true,
  kind: 'operation',
  payload: {
    operation,
    input: { params: { id: PROJECT_ID, ...(input.decisionId && { decisionId: input.decisionId }) }, body: input.body },
    summary: 'Change a decision',
  },
  targets: [
    { type: 'project', id: PROJECT_ID, name: 'Wohnanlage Lindengasse' },
    { type: 'member', id: COLLEAGUE, name: 'Anna Berger' },
    { type: 'document', id: SHEET, name: 'Variantenvergleich Fassade' },
  ],
  decisions,
})

const ANSWER = {
  answers: [
    { decisionId: TIMBER.id, revision: 2, answer: 'yes', replaces: [BASE.id] },
    { decisionId: HEATING.id, revision: 1, answer: 'no' },
  ],
}

export const DECISION_PROPOSALS: readonly OperationProposal[] = [
  proposal(
    DECISION_DEMO.record,
    DECISION_OPERATIONS.record,
    {
      body: {
        statement: 'Die Fassade wird mit Lärche verkleidet.',
        folder: 'Fassade',
        decidedByUserId: 'me',
        decidedOn: '2026-10-12',
        reason: 'Der Klinker ist zu schwer für die Bestandsmauer.',
        source: { label: 'Telefonat mit der Statikerin' },
        replaces: [CLINKER.id],
        documentIds: [SHEET],
      },
    },
    [CLINKER]
  ),
  proposal(
    DECISION_DEMO.recordForColleague,
    DECISION_OPERATIONS.record,
    { body: { statement: 'Das Honorar für die Einreichung bleibt pauschal.', decidedByUserId: COLLEAGUE, internal: true, source: { quote: 'Wir bleiben bei der Pauschale.' } } },
    []
  ),
  proposal(
    DECISION_DEMO.correct,
    DECISION_OPERATIONS.correct,
    { decisionId: CLINKER.id, body: { revision: 1, statement: 'Die Fassade wird mit rotem Klinker verkleidet.', decidedOn: '2026-10-07' } },
    [CLINKER]
  ),
  proposal(
    DECISION_DEMO.replaces,
    DECISION_OPERATIONS.replaces,
    { decisionId: TIMBER.id, body: { revision: 2, replaces: [] } },
    [TIMBER]
  ),
  proposal(DECISION_DEMO.answer, DECISION_OPERATIONS.answer, { body: ANSWER }, [TIMBER, HEATING, BASE]),
  proposal(DECISION_DEMO.moved, DECISION_OPERATIONS.answer, { body: ANSWER }, [{ ...TIMBER, revision: 3 }, HEATING, BASE]),
  proposal(DECISION_DEMO.unreadable, DECISION_OPERATIONS.answer, { body: ANSWER }, [TIMBER]),
  proposal(
    DECISION_DEMO.decide,
    DECISION_OPERATIONS.decide,
    { decisionId: ROOF.id, body: { revision: 1, statement: 'Das Dach wird extensiv begrünt.', decidedByName: 'Fam. Lindner', decidedOn: '2026-10-12' } },
    [ROOF]
  ),
  proposal(
    DECISION_DEMO.attach,
    DECISION_OPERATIONS.attach,
    { decisionId: TIMBER.id, body: { revision: 2, documentIds: [SHEET], takeOff: [id(71)] } },
    [TIMBER]
  ),
]

export const LISTED_DECISION_PROPOSALS: readonly ListedProposal[] = DECISION_PROPOSALS.map((one) => ({ proposal: one, documents: [] }))
