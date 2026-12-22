import type { ChatMessage } from '@/features/chat/types'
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

const ask = (content: string): ChatMessage => ({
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
