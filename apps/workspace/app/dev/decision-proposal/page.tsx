'use client'

import { I18nProvider } from '@/i18n'
import { DecisionReceipt } from '@/features/cards/components/DecisionReceipt'
import { DECISION_DEMO, DECISION_PROPOSALS, LISTED_DECISION_PROPOSALS } from '../_fixtures/decision-proposal'
import { useFakeProposalClient } from '../_fixtures/fake-proposals'

const TITLES: Readonly<Record<keyof typeof DECISION_DEMO, string>> = {
  record: 'Festhalten, von der Person selbst entschieden',
  recordForColleague: 'Festhalten, intern, eine Kollegin hat entschieden',
  correct: 'Berichtigen',
  replaces: 'Ersatz zurücknehmen',
  answer: 'Zwei Antworten auf einmal',
  moved: 'Inzwischen geändert',
  unreadable: 'Eine der Entscheidungen ist nicht lesbar',
  decide: 'Offene Frage entscheiden',
  attach: 'Datei dazulegen und eine andere wegnehmen',
}

export default function DecisionProposalPreviewPage() {
  const ready = useFakeProposalClient(LISTED_DECISION_PROPOSALS)
  return (
    <I18nProvider initialLocale="de">
      <main className="bg-background flex min-h-screen flex-col items-center gap-10 px-4 py-6 sm:p-10">
        {ready &&
          Object.entries(DECISION_DEMO).map(([key, id]) => {
            const proposal = DECISION_PROPOSALS.find((one) => one.id === id)
            return (
              proposal && (
                <section key={id} data-testid={`decision-scenario-${key}`} className="flex w-[680px] max-w-full flex-col gap-2">
                  <h2 className="text-section text-foreground">{TITLES[key as keyof typeof DECISION_DEMO]}</h2>
                  <DecisionReceipt proposalId={id} title={proposal.payload.summary} operation={proposal.payload.operation} input={proposal.payload.input} />
                </section>
              )
            )
          })}
      </main>
    </I18nProvider>
  )
}
