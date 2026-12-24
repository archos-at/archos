// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { render, screen, within } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { ChatThinking } from './ChatThinking'
import { useLayoutStore } from '@/features/layout/store'
import type { ConfidenceCheck } from '@/lib/conversations/confidence-check'
import type { RetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import {
  correctedCallScene,
  correctingLiveScene,
  failedCallCitations,
  failedCallScene,
  foldScene,
  givenUpCallScene,
  mockupCitations,
  mockupScene,
  nothingWorkedScene,
  retriedCallScene,
  singleReadCitations,
  singleReadScene,
} from '@/test-utils/work-list-scenes'
import { storedStep } from '@/test-utils/wire-v2-steps'
import { OPEN_WORK_STATUS } from '../lib/turn-event-keys'
import { plain, tEn } from './chat-thinking.fixtures'

const motionPref = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => motionPref.reduced }))

describe('ChatThinking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLayoutStore.setState({ showTechnicalReasoning: false })
    motionPref.reduced = false
  })

  describe('the header at a glance (2026-10)', () => {
    test('settled: the steps, what the answer cites, and the one worst warning', () => {
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={mockupCitations()}
          isThinking={false}
        />
      )
      const trigger = screen.getByRole('button')
      expect(within(trigger).getByText(/^Reasoning ·/)).toHaveTextContent(
        'Reasoning · 5 steps · 3 sources cited'
      )
      expect(screen.getByTestId('derivation-warning')).toHaveTextContent(
        plain(tEn('thinking.derivationWarning.open', { count: 1 }))
      )
      expect(trigger).toHaveAccessibleName(
        new RegExp(
          `^Done · Reasoning\u00A0· 5\\ssteps\u00A0· 3\\ssources cited · ${tEn('thinking.derivationWarning.open', { count: 1 })}$`
        )
      )
      expect(within(trigger).getByText(/^Reasoning/).textContent).toMatch(/^Reasoning\u00A0· 5\ssteps\u00A0· /)
    })

    test('a failed call outranks an open point', () => {
      render(
        <ChatThinking
          steps={foldScene(failedCallScene())}
          citations={failedCallCitations()}
          isThinking={false}
        />
      )
      expect(screen.getByTestId('derivation-warning')).toHaveTextContent('1 law lookup failed')
    })

    test('a failed call the turn made good by trying again warns of nothing', () => {
      render(
        <ChatThinking
          steps={foldScene(retriedCallScene())}
          citations={failedCallCitations()}
          isThinking={false}
        />
      )
      expect(screen.queryByTestId('derivation-warning')).not.toBeInTheDocument()
    })

    test('a refused call the agent corrected leaves nothing that failed, a given-up one still warns', () => {
      const { rerender } = render(
        <ChatThinking steps={foldScene(correctedCallScene())} isThinking={false} defaultOpen />
      )
      expect(screen.queryByTestId('derivation-warning')).not.toBeInTheDocument()
      expect(document.body).not.toHaveTextContent(tEn('thinking.work.failed'))

      rerender(<ChatThinking steps={foldScene(givenUpCallScene())} isThinking={false} defaultOpen />)
      expect(screen.getByTestId('derivation-warning')).toHaveTextContent('3 steps failed: 2 law lookups, 1 work step')
    })

    test('a turn whose every call failed shows a warning, never the green tick', () => {
      const { container } = render(<ChatThinking steps={foldScene(nothingWorkedScene())} isThinking={false} />)
      expect(screen.getByTestId('derivation-warning')).toHaveTextContent('2 queries in Archicad failed')
      expect(container.querySelector('.text-success')).toBeNull()
      expect(container.querySelector('.text-warning')).not.toBeNull()
    })

    test('a call just refused shows no failure while the turn works', () => {
      render(<ChatThinking steps={foldScene(correctingLiveScene())} isThinking defaultOpen />)
      expect(screen.getAllByTestId('work-row')).toHaveLength(2)
      expect(document.body).not.toHaveTextContent(tEn('thinking.work.failed'))
    })

    test('no warning while the turn works', () => {
      render(<ChatThinking steps={foldScene(failedCallScene())} isThinking />)
      expect(screen.queryByTestId('derivation-warning')).not.toBeInTheDocument()
    })

    const check = (
      level: 'low' | 'medium',
      count = 2,
      problem: 'unbacked' | 'contradicted' = 'unbacked'
    ): ConfidenceCheck => ({
      status: 'judged',
      level,
      sourcesChecked: 2,
      findings: ['Ausgabe April 2019 gilt seit 10. April 2021.', 'Mai 2023 ist nicht verbindlich.']
        .slice(0, count)
        .map((statement) => ({ statement, problem, reason: '', source: problem === 'contradicted' ? 'OIB-RL 4, 2.1' : 'none' })),
    })
    const contradicted = () => check('low', 2, 'contradicted')

    test('names each contradicted statement and what it was checked against once opened', () => {
      render(<ChatThinking steps={foldScene(mockupScene())} citations={mockupCitations()} confidenceCheck={contradicted()} isThinking={false} defaultOpen />)
      const named = within(screen.getByTestId('derivation-contradictions')).getAllByRole('listitem').map(({ textContent }) => textContent)
      expect(named).toEqual([
        `„Ausgabe April 2019 gilt seit 10. April 2021.“${tEn('confidence.againstRead.problems.contradicted')}${tEn('confidence.againstRead.checkedAgainst', { source: 'OIB-RL 4, 2.1' })}`,
        `„Mai 2023 ist nicht verbindlich.“${tEn('confidence.againstRead.problems.contradicted')}${tEn('confidence.againstRead.checkedAgainst', { source: 'OIB-RL 4, 2.1' })}`,
      ])
    })

    test('a contradiction held against nothing a reader could open is no warning', () => {
      const unnamed: ConfidenceCheck = { ...contradicted(), findings: contradicted().findings.map((finding) => ({ ...finding, source: 'none' })) }
      render(<ChatThinking steps={foldScene(mockupScene())} citations={mockupCitations()} confidenceCheck={unnamed} isThinking={false} defaultOpen />)
      expect(screen.queryByTestId('derivation-warning')?.textContent ?? '').not.toContain(plain(tEn('thinking.derivationWarning.contradicted', { count: 2 })))
      expect(trigger().querySelector('.text-success')).not.toBeNull()
      expect(screen.queryByTestId('derivation-contradictions')).toBeNull()
    })
    const trigger = () => document.querySelector('[data-derivation-trigger]')!

    test('an answer whose sources say something else is a warning, not a green check', () => {
      render(
        <ChatThinking
          steps={foldScene(failedCallScene())}
          citations={failedCallCitations()}
          confidenceCheck={contradicted()}
          isThinking={false}
        />
      )
      expect(screen.getByTestId('derivation-warning')).toHaveTextContent(
        plain(tEn('thinking.derivationWarning.contradicted', { count: 2 }))
      )
      expect(trigger().querySelector('.text-success')).toBeNull()
      expect(trigger().querySelector('.text-warning')).not.toBeNull()
      expect(trigger()).toHaveAccessibleName(new RegExp(`^${tEn('thinking.flagged')} · `))
    })

    test('unbacked findings never reach the header: the check stays green and no pill is shown', () => {
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={mockupCitations()}
          confidenceCheck={check('medium', 1)}
          isThinking={false}
        />
      )
      expect(trigger().querySelector('.text-success')).not.toBeNull()
      expect(screen.queryByTestId('derivation-warning')?.textContent ?? '').not.toMatch(/statement|Aussage/)
    })

    test('a general-knowledge answer with a contradiction stays „without research“ and carries the pill', () => {
      render(
        <ChatThinking
          steps={[]}
          confidenceCheck={contradicted()}
          answerText="Eine Brandwand trennt Brandabschnitte."
          isThinking={false}
          userQuestion="Was ist eine Brandwand?"
          answerConfidence="low"
        />
      )
      const line = screen.getByTestId('derivation-no-research')
      expect(plain(line.textContent)).toContain(
        `${tEn('thinking.noResearch')} · ${plain(tEn('thinking.derivationWarning.contradicted', { count: 2 }))}`
      )
      expect(line.querySelector('.text-warning')).not.toBeNull()
    })

    test('a turn that read the project’s open work says so instead of „nothing looked up“, and claims no missing source', () => {
      const openWork = storedStep({ id: 'status:documents', kind: 'status', slot: 'documents', key: OPEN_WORK_STATUS })
      render(<ChatThinking steps={[openWork]} answerText="Offen ist die Treppe." isThinking={false} userQuestion="Was ist offen?" />)
      const line = screen.getByTestId('derivation-no-research')
      expect(line).toHaveTextContent(tEn('thinking.openWorkRead'))
      expect(line).not.toHaveTextContent(tEn('thinking.noResearch'))
      expect(line).not.toHaveTextContent(tEn('thinking.noResearchNote'))
    })

    test('a turn that looked nothing up says it cited no source', () => {
      render(<ChatThinking steps={[]} answerText="Eine Brandwand trennt Brandabschnitte." isThinking={false} userQuestion="Was ist eine Brandwand?" />)
      expect(screen.getByTestId('derivation-no-research')).toHaveTextContent(tEn('thinking.noResearchNote'))
    })

    test('beside an approval, only a warning is worth the „without research“ line', () => {
      const answer = { steps: [], answerText: 'Der Plan ist geteilt.', isThinking: false, userQuestion: 'Teile den Plan', besidePrompt: true }
      const { rerender } = render(<ChatThinking {...answer} />)
      expect(screen.queryByTestId('derivation-no-research')).toBeNull()
      rerender(<ChatThinking {...answer} confidenceCheck={contradicted()} />)
      expect(screen.getByTestId('derivation-no-research')).toBeInTheDocument()
    })

    const ledger: RetrievalLedger = [
      {
        index: 0,
        key: 'status.retrieval.withQuery',
        tools: ['knowledge_search'],
        corpora: [],
        docs: [{ name: 'Planungsbericht.pdf', detail: 'p.1' }],
        newDocs: ['Planungsbericht.pdf'],
        hits: 1,
        documents: 1,
      },
    ]
    const askBack = 'Das hängt vom Landesrecht ab.\n\nIn welchem Bundesland liegt das Bauvorhaben?'

    test('an answer that read documents and then asked back is a Rückfrage, not „without research“', () => {
      render(
        <ChatThinking
          steps={[]}
          retrievalLedger={ledger}
          confidenceCheck={check('medium', 1)}
          answerText={askBack}
          isThinking={false}
          userQuestion="Welche Ausgabe der OIB-Richtlinie 6 gilt?"
        />
      )
      expect(screen.queryByTestId('derivation-no-research')).not.toBeInTheDocument()
      expect(trigger()).toHaveAccessibleName(new RegExp(`^${tEn('thinking.askedBack')} · `))
      expect(trigger().querySelector('.text-success')).toBeNull()
      expect(within(screen.getByRole('button')).getByText(tEn('thinking.askedBack'))).toBeInTheDocument()
    })

    test('a finding that sinks the answer outranks its question back', () => {
      render(
        <ChatThinking
          steps={[]}
          retrievalLedger={ledger}
          confidenceCheck={contradicted()}
          answerText={askBack}
          isThinking={false}
          userQuestion="Welche Ausgabe der OIB-Richtlinie 6 gilt?"
        />
      )
      expect(trigger()).toHaveAccessibleName(new RegExp(`^${tEn('thinking.flagged')} · `))
    })

    test('a cited answer under an assumption that invites a correction is no Rückfrage', () => {
      render(
        <ChatThinking
          steps={foldScene(mockupScene())}
          citations={mockupCitations()}
          answerText={'Ich gehe von Wien aus: mindestens 1,00 m [1].\n\nLiegt das Projekt in einem anderen Bundesland?'}
          isThinking={false}
        />
      )
      expect(trigger()).toHaveAccessibleName(new RegExp(`^${tEn('thinking.done')} · `))
      expect(trigger().querySelector('.text-success')).not.toBeNull()
    })

    test('an answer that asked back without researching says so in its one line', () => {
      render(
        <ChatThinking
          steps={[]}
          answerText="Welche Brandschutzklasse hat das Gebäude?"
          isThinking={false}
          userQuestion="Brauche ich eine Brandwand?"
          answerConfidence="medium"
        />
      )
      expect(screen.getByTestId('derivation-asked-back')).toHaveTextContent(
        tEn('thinking.askedBackHeadline')
      )
      expect(screen.queryByTestId('derivation-no-research')).not.toBeInTheDocument()
    })

    test('a turn of one call is that call: no graph', () => {
      render(
        <ChatThinking
          steps={foldScene(singleReadScene())}
          citations={singleReadCitations()}
          isThinking={false}
        />
      )
      const single = screen.getByTestId('derivation-single')
      expect(single).toHaveTextContent('Read: Brandschutzkonzeptp. 7 · cited 1')
      expect(within(single).getByRole('button')).toHaveAttribute('data-citation-marker', '1')
      expect(document.querySelector('[data-derivation-trigger]')).not.toBeInTheDocument()
      expect(screen.queryByTestId('reasoning-flow')).not.toBeInTheDocument()
    })
  })
})
