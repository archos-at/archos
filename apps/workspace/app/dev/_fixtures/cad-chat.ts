import type { ChatMessage } from '@/features/chat/types'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { ChangeOnCard } from '@/features/cad'
import { change, drawn, PROJECT_ID, REACHING_ROWS, REACHING_STEPS, ROOMS_ANSWER } from './cad'
import { STORIES_SCENE, WALL_SCENE } from './cad-plan'
import { proposalIdOf, type DecidedChange } from './cad-proposals'

const inChat = (change: ChangeOnCard): DecidedChange => ({ change, decided: 'proposed' })

const CHAT_CHANGES = {
  change: inChat(drawn(WALL_SCENE, 'previewed', { id: '7b1f0c52-3d0c-4a53-8a53-2f4d3f6c9b10' })),
  stories: inChat(drawn(STORIES_SCENE, 'previewed', { id: '7b1f0c52-3d0c-4a53-8a53-2f4d3f6c9b11' })),
  issue: inChat(
    change('previewed', {
      id: '7b1f0c52-3d0c-4a53-8a53-2f4d3f6c9b12',
      title: 'Geländer anpassen, Türfavoriten laden, Einreichung und IFC für die Statik ausgeben',
      changes: REACHING_ROWS,
      rehearsed: false,
      unrehearsed: REACHING_STEPS,
      takeBack: 'not',
      stays: ['Geländer anpassen'],
    })
  ),
}

export const CHANGES_IN_CHAT: readonly DecidedChange[] = Object.values(CHAT_CHANGES)

const CHECKED = `Ich habe **1.284 Elemente** im geöffneten Modell geprüft. **Zwei Vorgaben sind nicht erfüllt**, bei einer fehlt eine Angabe.

| Vorgabe | Betroffen | Gemessen |
| --- | --- | --- |
| Türbreite mind. 0,80 m (OIB-RL 4, 2.9.1) | 9 Türen | 0,70 bis 0,74 m |
| Trennwände REI 60 (OIB-RL 2, 3.1) | IW-021, IW-022 | EI 30 |
| Steigung der Treppe (OIB-RL 4, 3.2.1) | TR-01 | keine Angabe |

Die 11 Elemente sind in Archicad hervorgehoben. Das ist eine Orientierung und kein Nachweis.`

const step = (id: string, action: StoredAction): StoredThinkingStep => ({
  id,
  userMessageId: 'cad-q',
  timestamp: '2026-12-22T09:12:04+01:00',
  kind: 'action',
  round: 1,
  isComplete: true,
  action,
})

const TODOS: StoredThinkingStep = {
  id: 'todos',
  userMessageId: 'cad-q',
  timestamp: '2026-12-22T09:12:02+01:00',
  kind: 'todos',
  isComplete: true,
  todos: [
    { text: 'Wände im Erdgeschoss und ihre Brandschutzangaben lesen', status: 'completed' },
    { text: 'Wände ohne Angabe im Modell hervorheben', status: 'completed' },
  ],
}

const SHOWN_STEPS: StoredThinkingStep[] = [
  TODOS,
  step('s1', { verb: 'workspace', status: 'ok', target: 'cad-read', title: 'Brandschutz' }),
  step('s2', { verb: 'workspace', status: 'error', target: 'cad-read', query: 'Wall', failure: 'not_answering' }),
  step('s3', { verb: 'workspace', status: 'ok', target: 'cad-read', query: 'Wall', counts: { items: 15 } }),
  step('s4', { verb: 'workspace', status: 'ok', target: 'cad-show', counts: { items: 10 } }),
]

const AWAY_STEPS: StoredThinkingStep[] = [
  step('s1', { verb: 'workspace', status: 'error', target: 'cad-read', query: 'Wall', failure: 'not_answering' }),
  step('s2', { verb: 'workspace', status: 'error', target: 'cad-read', failure: 'not_open' }),
]

const ask = (content: string, thinkingSteps?: StoredThinkingStep[]): ChatMessage => ({
  ...(thinkingSteps ? { thinkingSteps } : {}),
  id: 'cad-q',
  role: 'user',
  messageType: 'user',
  content,
  timestamp: new Date('2026-12-22T09:12:00+01:00'),
})

const answer = (over: Partial<ChatMessage>): ChatMessage => ({
  id: 'cad-a',
  role: 'assistant',
  messageType: 'agent_response',
  content: '',
  restsOnRecords: true,
  timestamp: new Date('2026-12-22T09:12:20+01:00'),
  ...over,
})

const ROOM_NAMES = ['Vorraum', 'Lager Technik', 'WC – BF', 'Kühllager', 'TK-Lager', 'Trockenlager', 'Gastraum']
const roomRow = (_: unknown, index: number): string =>
  `| ${index < 24 ? 'EG' : '1. OG'} | Raum_${String(index + 31).padStart(3, '0')} | ${ROOM_NAMES[index % ROOM_NAMES.length]} | ${3 + (index % 9)},${10 + index} m² |`

const ROOMS = `**42 Räume** haben weniger als 12 m² Fläche.

| Geschoss | Raum | Bezeichnung | Fläche |
| --- | --- | --- | --- |
${Array.from({ length: 42 }, roomRow).join('\n')}

Das sagt nichts über ihre Nutzung aus.`

const QUESTION: ChatMessage = {
  id: 'cad-p',
  role: 'assistant',
  messageType: 'prompt',
  content: 'Was soll ich gestalterisch zuerst ändern?',
  timestamp: new Date('2026-12-22T09:12:20+01:00'),
  promptId: 'cad-p',
  promptInputType: 'choice',
  promptOptions: [
    { id: 'facade', label: 'Fassade: Farbe und Materialkontrast' },
    { id: 'windows', label: 'Fenster: Rahmen und Teilung' },
    { id: 'entrance', label: 'Eingang: Vordach und Pflanzen' },
  ],
}

export const answeredWith = (response: string, words: string): ChatMessage[] => [
  ...CAD_TURNS.question.map((message) =>
    message.id === QUESTION.id ? { ...message, isPromptResponded: true, promptResponse: response } : message
  ),
  ...(words ? [answer({ id: 'cad-next', content: words, isStreaming: true })] : []),
]

export const ANSWER_TO_CHOICE = Array.from(
  { length: 14 },
  (_, index) => `${index + 1}. Vorschlag für die Fassade: ein ruhiger, warmer Ton im Erdgeschoss und helle Laibungen.`
).join('\n')

const CHANGE_ASKED = 'Gib den Außenwänden im 2. OG den neuen Aufbau.'
const readWalls = (items: number): StoredThinkingStep[] => [step('s1', { verb: 'workspace', status: 'ok', target: 'cad-read', query: 'Wall', counts: { items } })]
const READ_FOR_CHANGE = readWalls(15)
const PROPOSED = 'Das würde ich ändern: Die Außenwände im 2. OG bekommen den neuen Aufbau, die Innenkante bleibt, wo sie ist.'

const proposed = (content: string, isStreaming: boolean, { change: shown }: DecidedChange = CHAT_CHANGES.change, asked = CHANGE_ASKED, read = READ_FOR_CHANGE): ChatMessage[] => [
  ask(asked, read),
  answer({
    content,
    isStreaming,
    cards: [
      {
        type: 'operation_proposal',
        proposal_id: proposalIdOf(shown),
        title: shown.title,
        operation: 'cad-change-apply',
        input: { params: { id: PROJECT_ID, changeId: shown.id } },
      },
    ],
  }),
]

export const CAD_TURNS: Record<string, ChatMessage[]> = {
  shown: [
    ask('Welche Außenwände im 2. OG haben keine Brandschutzangabe?', SHOWN_STEPS),
    answer({
      content:
        '**10 Außenwände** im 2. OG haben keine Brandschutzangabe.',
    }),
  ],
  rooms: [
    ask('Welche Räume sind kleiner als 12 m²?', SHOWN_STEPS),
    answer({ id: ROOMS_ANSWER, content: ROOMS }),
  ],
  nothing: [
    ask('Zeig mir die Fluchttüren.', [step('s1', { verb: 'workspace', status: 'ok', target: 'cad-show', counts: { items: 0 } })]),
    answer({ content: 'Im Modell ist keine Tür als Fluchttür gekennzeichnet.' }),
  ],
  question: [ask('Mach das Haus schöner, es wirkt alles so fad.'), QUESTION],
  settle: [
    ask('Welche Außenwände im 2. OG haben keine Brandschutzangabe?', SHOWN_STEPS),
    answer({ content: '**10 Außenwände** im 2. OG', isStreaming: true }),
  ],
  away: [
    ask('Welche Wände im Erdgeschoss haben keine Brandschutzangabe?', AWAY_STEPS),
    answer({ content: 'Ich konnte das Modell gerade nicht lesen: Archicad hat nicht geantwortet.' }),
  ],
  check: [
    ask('Prüfe das geöffnete Modell gegen die Bauvorschriften.'),
    answer({
      content: CHECKED,
      stages: {
        followUps: {
          items: [{ question: 'Türen auf 0,80 m ändern' }, { question: 'Trennwände auf REI 60 setzen' }],
        },
      },
    }),
  ],
  change: proposed(`${PROPOSED} Am Modell geschieht nichts, bis Sie zustimmen.`, false),
  stories: proposed('Das würde ich ändern: Alle Außenwände bekommen den neuen Aufbau, die Innenkante bleibt, wo sie ist.', false, CHAT_CHANGES.stories, 'Gib allen Außenwänden den neuen Aufbau.', readWalls(38)),
  issue: proposed('Das würde ich tun. Am Modell geschieht nichts, bis Sie zustimmen.', false, CHAT_CHANGES.issue, 'Pass das Geländer an, lade die Türfavoriten, gib die Einreichung aus und leg der Statik das IFC hin.', []),
  proposing: proposed(PROPOSED, true),
  rehearsing: [
    ask(CHANGE_ASKED, [...READ_FOR_CHANGE, { ...step('s2', { verb: 'workspace', status: 'running', target: 'cad-change-preview' }), isComplete: false }]),
    answer({ isStreaming: true }),
  ],
  streaming: [
    ask('Prüfe das geöffnete Modell gegen die Bauvorschriften.'),
    answer({
      content: 'Ich habe **1.284 Elemente** im geöffneten Modell geprüft. **Zwei Vorgaben sind nicht',
      isStreaming: true,
    }),
  ],
}
