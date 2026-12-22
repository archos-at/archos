'use client'

import { useMemo } from 'react'
import { ExternalLink } from 'lucide-react'
import { A2uiCard } from '@/features/a2ui/A2uiCard'
import type { CardRenderer } from '@/features/a2ui/catalog'
import { DrawnCard } from '@/features/cards/components/drawn-card'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { isTerminalAskState } from '@/lib/agent-asks/ask-states'
import { isDrawnCard } from '@/shared/cards/drawn-cards'
import { Notice, Unreadable, Waiting, type HostApp, type ViewProps } from '../host/host-app'
import { evidenceOfResult, type Evidence, type EvidenceSource } from './evidence-of-result'

const renderDrawnCard: CardRenderer = (card) => (isDrawnCard(card) ? <DrawnCard card={card} /> : null)

export function AnswerEvidenceView({ app, result }: Pick<ViewProps, 'app' | 'result'>) {
  const t = useTranslations(mcpAppsCopy)
  const ask = useMemo(() => (result ? evidenceOfResult(result) : null), [result])
  if (!result) return <Waiting />
  if (!ask) return <Unreadable />
  if (!isTerminalAskState(ask.state)) return <Notice testId="answer-evidence-working">{t('answerEvidence.working')}</Notice>
  if (!ask.answer) return <Notice testId="answer-evidence-none">{ask.reason ?? t('answerEvidence.noAnswer')}</Notice>
  return <Answer app={app} ask={ask} answer={ask.answer} />
}

function Answer({ app, ask, answer }: { app: HostApp; ask: Evidence; answer: NonNullable<Evidence['answer']> }) {
  const t = useTranslations(mcpAppsCopy)
  const { url } = ask
  return (
    <div className="flex flex-col gap-4">
      {answer.cards.map((card, index) => (
        <A2uiCard key={index} card={card} surfaceKey={`answer-${index}`} render={renderDrawnCard} />
      ))}
      <Confidence answer={answer} />
      <Sources app={app} sources={answer.sources ?? []} />
      {url && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="answer-evidence-open" onClick={() => void app.openLink({ url })}>
          {t('answerEvidence.open')}
          <ExternalLink aria-hidden />
        </Button>
      )}
    </div>
  )
}

function Confidence({ answer }: { answer: NonNullable<Evidence['answer']> }) {
  const t = useTranslations(mcpAppsCopy)
  if (answer.confidencePending) return <Notice testId="answer-evidence-confidence">{t('answerEvidence.confidencePending')}</Notice>
  if (!answer.confidence) return null
  const { level, cappedReason, reason } = answer.confidence
  const why = cappedReason ?? reason
  return (
    <div className="flex flex-col gap-0.5" data-testid="answer-evidence-confidence">
      <p className="text-sm font-medium">{t(`answerEvidence.confidence.${level}`)}</p>
      {why && <p className="text-muted-foreground text-sm">{why}</p>}
    </div>
  )
}

function Sources({ app, sources }: { app: HostApp; sources: EvidenceSource[] }) {
  const t = useTranslations(mcpAppsCopy)
  if (sources.length === 0) return <Notice testId="answer-evidence-unsourced">{t('answerEvidence.noSources')}</Notice>
  return (
    <section className="flex flex-col gap-1">
      <SectionLabel as="h2">{t('answerEvidence.sources', { count: sources.length })}</SectionLabel>
      <ol className="flex flex-col" data-testid="answer-evidence-sources">
        {sources.map((source, index) => (
          <li key={index}>
            <button
              type="button"
              data-testid="answer-evidence-source-open"
              onClick={() => void app.openLink({ url: source.url })}
              className="rounded-control hover:bg-hover focus-visible:ring-ring flex min-h-9 w-full items-baseline gap-2 px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 pointer-coarse:min-h-11"
            >
              <span className="text-muted-foreground w-5 shrink-0 text-xs tabular-nums">{index + 1}</span>
              <span className="flex min-w-0 flex-col">
                <span>
                  {source.name}
                  {(source.clause || source.page !== undefined) && (
                    <span className="text-muted-foreground">
                      {source.clause ? `, ${source.clause}` : ''}
                      {source.page === undefined ? '' : `, ${t('answerEvidence.page', { page: source.page })}`}
                    </span>
                  )}
                </span>
                {source.binding && <span className="text-muted-foreground text-xs">{source.binding}</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
