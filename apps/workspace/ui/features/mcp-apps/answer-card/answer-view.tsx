'use client'

import { useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { SectionLabel } from '@/components/ui/section-label'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ConfidenceChip } from '@/features/chat/answer-confidence'
import { useTranslations } from '@/i18n'
import { answerCardCopy } from '@/i18n/namespaces/answer-card'
import { chatCopy } from '@/i18n/namespaces/chat'
import { CAPPED_REASONS, type AnswerConfidenceCappedReason } from '@/lib/conversations/message-provenance'
import { PRODUCT_NAME } from '@/lib/brand'
import { isOpenable, type CardAsk, type CardSource } from './ask-of-result'
import { CITE_TAG, UNVERIFIED_TAG, cardBodyOf, remarkAnswerMarks, type CardReference, type Unverified } from './answer-marks'

export type OpenLink = (url: string) => void

type MarkProps = { node?: { properties?: Record<string, unknown> } }

const cappedReasonOf = (value: string | undefined): AnswerConfidenceCappedReason | undefined =>
  (CAPPED_REASONS as readonly string[]).includes(value ?? '') ? (value as AnswerConfidenceCappedReason) : undefined

function Passage({ text }: { text: string }) {
  return <blockquote className="border-border text-muted-foreground border-l-2 pl-3 text-xs leading-relaxed">{text}</blockquote>
}

function CiteMarker({ reference, open }: { reference: CardReference | undefined; open: OpenLink }) {
  const t = useTranslations(answerCardCopy)
  if (!reference) return null
  const { number, label, url, source } = reference
  const trigger = (
    <button
      type="button"
      className="touch-target bg-muted text-foreground hover:bg-selected ml-0.5 inline rounded px-1 py-px align-super text-[10px] font-medium leading-none"
      aria-label={t('openSourceAria', { number, label })}
      data-testid={`answer-cite-${number}`}
      onClick={() => url && open(url)}
    >
      {number}
    </button>
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent className="flex max-w-xs flex-col gap-1.5">
        <span className="font-medium">{label}</span>
        {source?.excerpt ? <span className="text-xs italic opacity-80">{source.excerpt}</span> : null}
      </TooltipContent>
    </Tooltip>
  )
}

function UnverifiedMark({ kind }: { kind: Unverified }) {
  const t = useTranslations(answerCardCopy)
  return (
    <Chip variant="warning" size="sm" className="mx-0.5 align-baseline" data-testid={`answer-unverified-${kind}`}>
      {t(kind === 'citation' ? 'unverifiedCitation' : 'unverifiedQuote')}
    </Chip>
  )
}

function markdownComponents(references: ReadonlyMap<number, CardReference>, open: OpenLink): Components {
  const marks = {
    [CITE_TAG]: ({ node }: MarkProps) => (
      <CiteMarker reference={references.get(Number(node?.properties?.dataNumber))} open={open} />
    ),
    [UNVERIFIED_TAG]: ({ node }: MarkProps) => <UnverifiedMark kind={node?.properties?.dataKind === 'quote' ? 'quote' : 'citation'} />,
  }
  return {
    ...(marks as unknown as Components),
    p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
    ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
    ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
    h1: ({ children }) => <h3 className="mt-3 mb-1 font-semibold">{children}</h3>,
    h2: ({ children }) => <h3 className="mt-3 mb-1 font-semibold">{children}</h3>,
    h3: ({ children }) => <h4 className="mt-3 mb-1 font-medium">{children}</h4>,
    h4: ({ children }) => <h4 className="mt-3 mb-1 font-medium">{children}</h4>,
    blockquote: ({ children }) => <blockquote className="border-border text-muted-foreground my-2 border-l-2 pl-3">{children}</blockquote>,
    table: ({ children }) => (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-xs">{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border-border border-b px-2 py-1 text-left font-medium">{children}</th>,
    td: ({ children }) => <td className="border-border border-b px-2 py-1 align-top">{children}</td>,
    code: ({ children }) => <code className="bg-muted rounded px-1 font-mono text-xs">{children}</code>,
    a: ({ href, children }: ComponentProps<'a'>) =>
      isOpenable(href) ? (
        <Button variant="inline" type="button" data-testid="answer-link-open" onClick={() => open(href)}>
          {children}
        </Button>
      ) : (
        <span>{children}</span>
      ),
  }
}

function AnswerMarkdown({ markdown, references, open }: { markdown: string; references: ReadonlyMap<number, CardReference>; open: OpenLink }) {
  const plugins = useMemo(() => [remarkGfm, remarkAnswerMarks(new Set(references.keys()))], [references])
  const components = useMemo(() => markdownComponents(references, open), [references, open])
  return (
    <div className="text-foreground text-sm leading-relaxed" data-testid="answer-text">
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {markdown}
      </ReactMarkdown>
    </div>
  )
}

function SourceRow({ number, label, source, url, open }: { number?: number; label: string; source?: CardSource; url?: string; open: OpenLink }) {
  const t = useTranslations(answerCardCopy)
  const [shown, setShown] = useState(false)
  return (
    <li className="flex flex-col gap-1.5" data-testid="answer-source">
      <div className="flex items-start gap-2">
        {number !== undefined ? (
          <span className="bg-muted mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded px-1 text-[11px] font-medium">{number}</span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm">{label}</span>
          <div className="flex flex-wrap items-center gap-2">
            {source ? (
              <Chip variant="muted" size="sm">
                {t(`kinds.${source.kind}`)}
              </Chip>
            ) : null}
            {source?.excerpt ? (
              <Button
                variant="inline"
                type="button"
                className="text-xs"
                aria-expanded={shown}
                data-testid="answer-passage-toggle"
                onClick={() => setShown((was) => !was)}
              >
                {t(shown ? 'hidePassage' : 'showPassage')}
              </Button>
            ) : null}
            {isOpenable(url) ? (
              <Button
                variant="inline"
                type="button"
                className="text-xs"
                aria-label={t('openSourceAria', { number: number ?? '', label })}
                data-testid="answer-source-open"
                onClick={() => open(url)}
              >
                {t('openSource')}
                <ExternalLink className="ml-1 inline size-3" aria-hidden />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {shown && source?.excerpt ? <Passage text={source.excerpt} /> : null}
    </li>
  )
}

function Sources({ references, unnumbered, open }: { references: ReadonlyMap<number, CardReference>; unnumbered: readonly CardSource[]; open: OpenLink }) {
  const tChat = useTranslations(chatCopy)
  const numbered = [...references.values()].sort((a, b) => a.number - b.number)
  if (numbered.length === 0 && unnumbered.length === 0) {
    return <p className="text-muted-foreground text-xs" data-testid="answer-no-sources">{tChat('answerSources.gapLabel')}</p>
  }
  return (
    <section className="flex flex-col gap-2" aria-label={tChat('answerSources.ariaLabel')}>
      <SectionLabel as="h3">{tChat('answerSources.label')}</SectionLabel>
      <ol className="flex flex-col gap-3">
        {numbered.map((reference) => (
          <SourceRow key={`n${reference.number}`} number={reference.number} label={reference.label} source={reference.source} url={reference.url} open={open} />
        ))}
        {unnumbered.map((source) => (
          <SourceRow key={`${source.documentId}:${source.page ?? ''}`} label={source.citation} source={source} url={source.url} open={open} />
        ))}
      </ol>
    </section>
  )
}

function Frame({ children, ask, open }: { children: ReactNode; ask: CardAsk | null; open: OpenLink }) {
  const t = useTranslations(answerCardCopy)
  const confidence = ask?.answer?.confidence
  return (
    <article className="flex flex-col gap-3" data-testid="answer-card">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel as="h2">{t('heading', { productName: PRODUCT_NAME })}</SectionLabel>
        {confidence ? (
          <ConfidenceChip confidence={confidence.level} reason={confidence.reason} cappedReason={cappedReasonOf(confidence.cappedReason)} />
        ) : null}
      </header>
      {children}
      {isOpenable(ask?.url) ? (
        <footer>
          <Button variant="inline" type="button" className="text-xs" onClick={() => open(ask.url as string)} data-testid="answer-open-conversation">
            {t('openConversation', { productName: PRODUCT_NAME })}
            <ExternalLink className="ml-1 inline size-3" aria-hidden />
          </Button>
        </footer>
      ) : null}
    </article>
  )
}

export function AnswerView({ ask, following, open }: { ask: CardAsk; following: boolean; open: OpenLink }) {
  const t = useTranslations(answerCardCopy)
  const body = useMemo(() => (ask.answer ? cardBodyOf(ask.answer.text, ask.answer.sources ?? []) : null), [ask.answer])

  if (ask.state === 'completed' && ask.answer && body) {
    return (
      <Frame ask={ask} open={open}>
        <AnswerMarkdown markdown={body.markdown} references={body.references} open={open} />
        <Sources references={body.references} unnumbered={body.unnumbered} open={open} />
        {ask.documents.length > 0 ? (
          <p className="text-muted-foreground text-xs" data-testid="answer-filed">
            {t('filed')}: {ask.documents.map((document) => document.name).join(', ')}
          </p>
        ) : null}
      </Frame>
    )
  }
  if (ask.state === 'submitted' || ask.state === 'working') {
    return (
      <Frame ask={ask} open={open}>
        <p className="text-muted-foreground flex items-center gap-2 text-sm" data-testid="answer-working">
          {following ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {t(following ? 'working' : 'workingElsewhere', { productName: PRODUCT_NAME })}
        </p>
      </Frame>
    )
  }
  const ended = ask.state === 'completed' ? 'failed' : ask.state
  return (
    <Frame ask={ask} open={open}>
      <p className="text-sm" data-testid="answer-ended">
        {t(`ended.${ended}`, { productName: PRODUCT_NAME })}
      </p>
      {ask.reason ? <p className="text-muted-foreground text-xs">{ask.reason}</p> : null}
    </Frame>
  )
}
