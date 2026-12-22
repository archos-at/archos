'use client'

import { useMemo, useState } from 'react'
import { Check, ExternalLink, TriangleAlert } from 'lucide-react'
import { A2uiCard } from '@/features/a2ui/A2uiCard'
import type { CardRenderer } from '@/features/a2ui/catalog'
import { DrawnCard } from '@/features/cards/drawn-card'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { isTerminalAskState } from '@/lib/agent-asks/ask-states'
import { isDrawnCard } from '@/shared/cards/drawn-cards'
import { Notice, Unreadable, Waiting, type HostApp, type ViewProps } from '../host/host-app'
import { AskAbout } from '../host/ask-about'
import { tellAssistant } from '../host/call-tool'
import { splitReportSources } from '@/features/layout/report-sources'
import { CitedText, type CitedPlace } from './cited-text'
import { PassagePanel } from './passage-panel'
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

const numbersOf = (source: EvidenceSource): number[] => source.numbers ?? []

function Answer({ app, ask, answer }: { app: HostApp; ask: Evidence; answer: NonNullable<Evidence['answer']> }) {
  const t = useTranslations(mcpAppsCopy)
  const { url, question, author } = ask
  const quotesAlone = author === 'assistant' && !answer.text
  const sources = useMemo(() => [...(answer.sources ?? [])].sort((a, b) => (a.numbers?.[0] ?? 100) - (b.numbers?.[0] ?? 100)), [answer.sources])
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        {question && <h1 className="text-page-title line-clamp-3 font-medium text-balance">{question}</h1>}
        {author === 'assistant' ? <Checked sources={sources} /> : <Confidence answer={answer} />}
      </header>
      {answer.text && <CitedAnswer app={app} text={answer.text} sources={sources} question={question ?? null} />}
      {quotesAlone && sources.map((source, index) => <PassagePanel key={index} app={app} source={source} question={question ?? null} />)}
      <Doubts app={app} doubts={answer.doubts ?? []} />
      {answer.cards.map((card, index) => (
        <A2uiCard key={index} card={card} surfaceKey={`answer-${index}`} render={renderDrawnCard} />
      ))}
      {!quotesAlone && <Sources app={app} sources={sources} />}
      {url && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="answer-evidence-open" onClick={() => void app.openLink({ url })}>
          {t('answerEvidence.open')}
          <ExternalLink aria-hidden />
        </Button>
      )}
    </div>
  )
}

/** The answer as it was given, each number in it opening the passage it stands for right below the sentence. */
function CitedAnswer({ app, text, sources, question }: { app: HostApp; text: string; sources: EvidenceSource[]; question: string | null }) {
  const body = useMemo(() => splitReportSources(text, { unnumbered: true }).body.trimEnd(), [text])
  const byNumber = useMemo(() => new Map(sources.flatMap((source) => numbersOf(source).map((number) => [number, source] as const))), [sources])
  const known = useMemo(() => new Set(byNumber.keys()), [byNumber])
  const flagged = useMemo(() => new Set([...byNumber].filter(([, { verdict }]) => verdict === 'absent' || verdict === 'no-document').map(([number]) => number)), [byNumber])
  const [open, setOpen] = useState<CitedPlace | null>()
  const onOpen = (place: CitedPlace | null) => {
    setOpen(place)
    const read = place && byNumber.get(place.number)
    if (read) void tellAssistant(app, `The person opened citation [${place.number}] of the answer: "${read.name}"${read.page ? `, page ${read.page}` : ''}.`)
  }
  return (
    <CitedText
      text={body}
      known={known}
      flagged={flagged}
      open={open}
      onOpen={onOpen}
      label={(number) => byNumber.get(number)?.name ?? ''}
      passageOf={(number) => {
        const source = byNumber.get(number)
        return source && <PassagePanel key={number} app={app} source={source} question={question} />
      }}
    />
  )
}

/** How many of the assistant's quotes stand in the documents: a count of a comparison, never a judgement of the answer. */
function Checked({ sources }: { sources: EvidenceSource[] }) {
  const t = useTranslations(mcpAppsCopy)
  const found = sources.filter((source) => source.verdict === 'verbatim').length
  const missing = sources.filter((source) => source.verdict === 'absent' || source.verdict === 'no-document').length
  return (
    <div className="flex items-start gap-2 text-sm" data-testid="answer-evidence-checked">
      {missing > 0 ? <TriangleAlert aria-hidden className="text-error mt-0.5 size-4 shrink-0" /> : <Check aria-hidden className="mt-0.5 size-4 shrink-0" />}
      <p className="text-pretty">
        <span className="font-medium">{t('answerEvidence.checked', { found, count: sources.length })}</span>
        <span className="text-muted-foreground block">{t('answerEvidence.byAssistant')}</span>
      </p>
    </div>
  )
}

function Doubts({ app, doubts }: { app: HostApp; doubts: NonNullable<NonNullable<Evidence['answer']>['doubts']> }) {
  const t = useTranslations(mcpAppsCopy)
  if (doubts.length === 0) return null
  return (
    <section className="flex flex-col gap-3" data-testid="answer-evidence-doubts">
      <SectionLabel as="h2">{t('answerEvidence.doubts')}</SectionLabel>
      <ul className="flex flex-col gap-4">
        {doubts.map(({ statement, reason }, index) => (
          <li key={index} className="flex items-start gap-3">
            <TriangleAlert aria-hidden className="text-warning mt-0.5 size-4 shrink-0" />
            <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
              <p className="text-pretty">
                <span className="font-medium">{statement}</span>
                <span className="text-muted-foreground block">{reason}</span>
              </p>
              <AskAbout app={app} label={t('answerEvidence.settle')} question={t('answerEvidence.askSettle', { statement })} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

const LEVELS = ['low', 'medium', 'high'] as const

function Confidence({ answer }: { answer: NonNullable<Evidence['answer']> }) {
  const t = useTranslations(mcpAppsCopy)
  if (answer.confidencePending) return <Notice testId="answer-evidence-confidence">{t('answerEvidence.confidencePending')}</Notice>
  if (!answer.confidence) return null
  const { level, cappedReason, reason } = answer.confidence
  const why = cappedReason ?? (answer.doubts?.length ? undefined : reason)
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
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-6" data-testid="answer-evidence-sources">
        {sources.map((source, index) => (
          <SourceSheet key={index} app={app} source={source} number={numbersOf(source).join(', ') || String(index + 1)} />
        ))}
      </ol>
    </section>
  )
}
