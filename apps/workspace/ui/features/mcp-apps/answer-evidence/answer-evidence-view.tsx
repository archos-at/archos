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
import { cn } from '@/lib/utils'
import { isTerminalAskState } from '@/lib/agent-asks/ask-states'
import { isDrawnCard } from '@/shared/cards/drawn-cards'
import { Notice, Unreadable, Waiting, type HostApp, type ViewProps } from '../host/host-app'
import { SourceSheet } from './source-sheet'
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
  const { url, question } = ask
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        {question && <h1 className="text-page-title line-clamp-3 font-medium text-balance">{question}</h1>}
        <Confidence answer={answer} />
      </header>
      {answer.cards.map((card, index) => (
        <A2uiCard key={index} card={card} surfaceKey={`answer-${index}`} render={renderDrawnCard} />
      ))}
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

const LEVELS = ['low', 'medium', 'high'] as const

function Confidence({ answer }: { answer: NonNullable<Evidence['answer']> }) {
  const t = useTranslations(mcpAppsCopy)
  if (answer.confidencePending) return <Notice testId="answer-evidence-confidence">{t('answerEvidence.confidencePending')}</Notice>
  if (!answer.confidence) return null
  const { level, cappedReason, reason } = answer.confidence
  const why = cappedReason ?? reason
  const reached = LEVELS.indexOf(level)
  return (
    <div className="flex items-start gap-3" data-testid="answer-evidence-confidence">
      <span aria-hidden className="flex h-5 shrink-0 items-end gap-0.5">
        {LEVELS.map((step, index) => (
          <span key={step} className={cn('w-1.5 rounded-full', STEP_HEIGHT[step], index <= reached ? 'bg-foreground' : 'bg-foreground/15')} />
        ))}
      </span>
      <p className="text-sm text-pretty">
        <span className="font-medium">{t(`answerEvidence.confidence.${level}`)}</span>
        {why && <span className="text-muted-foreground block">{why}</span>}
      </p>
    </div>
  )
}

const STEP_HEIGHT = { low: 'h-2', medium: 'h-3.5', high: 'h-5' } as const

function Sources({ app, sources }: { app: HostApp; sources: EvidenceSource[] }) {
  const t = useTranslations(mcpAppsCopy)
  if (sources.length === 0) return <Notice testId="answer-evidence-unsourced">{t('answerEvidence.noSources')}</Notice>
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel as="h2">{t('answerEvidence.sources', { count: sources.length })}</SectionLabel>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-4 gap-y-6" data-testid="answer-evidence-sources">
        {sources.map((source, index) => (
          <SourceSheet key={index} app={app} source={source} number={index + 1} />
        ))}
      </ol>
    </section>
  )
}
