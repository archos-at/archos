// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { fireEvent, render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n/context'
import { describe, expect, test } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { storedSteps } from '@/test-utils/wire-v2-steps'
import oib from '@/test-utils/stored-answers/oib-2-overview.json'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import {
  mapServerMessageToChatMessage,
  type ServerMessageInput,
} from '@/features/chat/lib/server-message-mapper'
import { ChatThinking } from './ChatThinking'

const turn = oib as unknown as { question: ServerMessageInput; answer: ServerMessageInput }
const answer = mapServerMessageToChatMessage(turn.answer)
const steps = mapServerMessageToChatMessage(turn.question)?.thinkingSteps ?? []

const STORED_FILE = /\.(?:pdf|docx?|xlsx?|md|ifc|dwg)\b|[0-9a-f]{10,}|-text-[0-9a-f]/i
const PLUMBING = /knowledge_search|read_file|read_passage|law_lookup|base_corpus|office_shelf|checkpoint|\/law\/|\/skills\//
const CUT_MID_WORD = /\p{L}…/u

const openEveryStep = () => {
  for (const gist of screen.queryAllByTestId('work-round-gist')) fireEvent.click(gist)
}

const visibleText = (root: HTMLElement): string[] => {
  const texts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim()
      if (text) texts.push(text)
    }
    node.childNodes.forEach(walk)
  }
  walk(root)
  return texts
}

const expectPersonWords = (root: HTMLElement) => {
  for (const text of visibleText(root)) {
    expect(text, 'a stored file name').not.toMatch(STORED_FILE)
    expect(text, 'a tool, shelf or mount name').not.toMatch(PLUMBING)
    expect(text, 'a value cut inside a word').not.toMatch(CUT_MID_WORD)
  }
}

const inLocale = (locale: 'de' | 'en', ui: React.ReactElement) =>
  render(
    <I18nProvider initialLocale={locale} fixedLocale>
      {ui}
    </I18nProvider>
  )

const liveUpTo = (id: string): StoredThinkingStep[] => {
  const cut = steps.slice(0, steps.findIndex((step) => step.id === id) + 1)
  return cut.map((step, i) => (i === cut.length - 1 ? { ...step, isComplete: false } : step))
}

describe('the Herleitung of „was weißt du zur oib 2“ (dev, 2026-12-03) speaks the person’s words', () => {
  for (const locale of ['de', 'en'] as const) {
    test(`${locale}: the settled Herleitung names no file, no tool and cuts no word`, () => {
      const restore = installLayoutObservers()
      const { container } = inLocale(
        locale,
        <ChatThinking
          steps={steps}
          isThinking={false}
          defaultOpen
          userQuestion={turn.question.content}
          answerConfidence={answer?.answerConfidence}
          citations={answer?.citations}
          answerId={answer?.id}
          retrievalLedger={answer?.retrievalLedger}
        />
      )
      expectPersonWords(container)
      restore()
    })

    for (const id of steps.filter((step) => step.kind === 'retrieval' || step.kind === 'action').map((step) => step.id)) {
      test(`${locale}: live at ${id}, the line and the rows name no file and cut no word`, () => {
        const restore = installLayoutObservers()
        const { container } = inLocale(
          locale,
          <ChatThinking steps={liveUpTo(id)} isThinking defaultOpen userQuestion={turn.question.content} />
        )
        expectPersonWords(container)
        restore()
      })
    }
  }

  test('the read rows say the pages that were read, by the document’s title', () => {
    const restore = installLayoutObservers()
    inLocale(
      'de',
      <ChatThinking
        steps={steps}
        isThinking={false}
        defaultOpen
        userQuestion={turn.question.content}
        citations={answer?.citations}
        retrievalLedger={answer?.retrievalLedger}
      />
    )
    openEveryStep()
    const reads = screen.getAllByTestId('work-row').filter((row) => row.dataset.verb === 'read')
    expect(reads.map((row) => row.textContent)).toEqual([
      'Liest OIB-Richtlinie 2, Ausgabe Mai 2023, S. 21 Stelle',
      'Liest OIB-Richtlinie 2, Ausgabe Mai 2023, S. 4–52 Stellen',
    ])
    restore()
  })
})

describe('a search reads as what the colleague does; the question it asked stays beneath', () => {
  const question = 'Welche Bestimmungen der Arbeitsstättenverordnung gelten für Fluchtwege in Büros?'
  const searched = storedSteps([
    { id: 'status:retrieval:0', kind: 'retrieval', round: 0, key: 'status.retrieval.withQuery', values: { corpus: 'knowledge,ris', query: 'Welche Bestimmungen der…' } },
    { id: 'a1', call_id: 'c1', kind: 'action', round: 0, verb: 'search', mode: 'meaning', shelf: 'base', query: question, status: 'ok', counts: { hits: 12, documents: 4 } },
    { id: 'a2', call_id: 'c2', kind: 'action', round: 0, verb: 'law', target: 'Arbeitsstättenverordnung', query: question, status: 'ok', counts: { hits: 2 } },
  ])

  test('the row heads with verb and place, the query is the line under it, whole', () => {
    const restore = installLayoutObservers()
    inLocale('de', <ChatThinking steps={searched} isThinking={false} defaultOpen userQuestion="Fluchtwege im Büro?" />)
    openEveryStep()
    const [search, law] = screen.getAllByTestId('work-row')
    expect(search).toHaveTextContent(/^Sucht im Basiswissen„Welche Bestimmungen/)
    expect(law).toHaveTextContent(/^Sucht im RIS: Arbeitsstättenverordnung„Welche/)
    for (const detail of screen.getAllByTestId('work-row-detail')) expect(detail).toHaveTextContent(`„${question}“`)
    restore()
  })

  test('the live line says where it searches and never quotes the question', () => {
    inLocale('de', <ChatThinking steps={searched.slice(0, 1)} isThinking userQuestion="Fluchtwege im Büro?" />)
    expect(screen.getByText('Sucht in den Dokumenten und im RIS …')).toBeInTheDocument()
    expect(screen.queryByText(/Welche Bestimmungen/)).toBeNull()
  })
})
