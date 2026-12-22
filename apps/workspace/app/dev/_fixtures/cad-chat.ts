import type { ChatMessage } from '@/features/chat/types'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { change, PROJECT_ID } from './cad'
import { proposalIdOf, type DecidedChange } from './cad-proposals'

export const CHAT_CHANGE: DecidedChange = {
  change: change('previewed', { id: '7b1f0c52-3d0c-4a53-8a53-2f4d3f6c9b10' }),
  decided: 'proposed',
}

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
  step('s3', { verb: 'workspace', status: 'ok', target: 'cad-read', query: 'Wall', counts: { items: 58 } }),
  step('s4', { verb: 'workspace', status: 'ok', target: 'cad-show', counts: { items: 57 } }),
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
  timestamp: new Date('2026-12-22T09:12:20+01:00'),
  ...over,
})

export const CAD_TURNS: Record<string, ChatMessage[]> = {
  shown: [
    ask('Welche Wände im Erdgeschoss haben keine Brandschutzangabe? Zeig sie mir im Modell.', SHOWN_STEPS),
    answer({
      content:
        'Im Erdgeschoss haben **57 Wände keine eingetragene Brandschutz-Minutenangabe**. Ich habe sie im Archicad-Modell hervorgehoben. Eine Wand hat einen Eintrag: AW_trag017 mit 90 Minuten.',
    }),
  ],
  settle: [
    ask('Welche Wände im Erdgeschoss haben keine Brandschutzangabe? Zeig sie mir im Modell.', SHOWN_STEPS),
    answer({ content: 'Im Erdgeschoss haben **57 Wände keine eingetragene', isStreaming: true }),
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
  change: [
    ask('Setz die Trennwände auf EI 90 und die Türen auf 90 cm.'),
    answer({
      content: 'Das würde ich ändern. Am Modell geschieht nichts, bis Sie zustimmen.',
      cards: [
        {
          type: 'operation_proposal',
          proposal_id: proposalIdOf(CHAT_CHANGE.change),
          title: CHAT_CHANGE.change.title,
          operation: 'cad-change-apply',
          input: { params: { id: PROJECT_ID, changeId: CHAT_CHANGE.change.id } },
        },
      ],
    }),
  ],
  streaming: [
    ask('Prüfe das geöffnete Modell gegen die Bauvorschriften.'),
    answer({
      content: 'Ich habe **1.284 Elemente** im geöffneten Modell geprüft. **Zwei Vorgaben sind nicht',
      isStreaming: true,
    }),
  ],
}
