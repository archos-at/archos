import { CheckCircle2, CircleHelp, CircleMinus, TriangleAlert } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { citationNumbers, isCited, type CitedDocument } from '../../lib/citations'
import { documentLocation } from '../../lib/derivation-basis'
import { JOIN, type HeaderStatus } from '../../lib/derivation-header'
import { documentEdition, documentShortName } from '../../lib/document-names'
import type { WorkRow } from '../../lib/work-list'
import { settledHead, workParts } from '../../lib/work-sentence'
import { isConnectorStep } from '../../lib/workspace-operations'
import { CitationMarkers } from '../CitationMarker'
import { StepIcon } from '../reasoning/StepIcon'

const LINE_WITHOUT_BOX = 'w-full px-4 py-1.5'

export function NoResearchLine({ status, warning, readOpenWork = false }: { status: HeaderStatus; warning?: string; readOpenWork?: boolean }) {
  const t = useTranslations(chatCopy)
  const askedBack = status === 'askedBack'
  const Glyph = askedBack ? CircleHelp : status === 'flagged' ? TriangleAlert : CircleMinus
  const tone = askedBack ? 'text-brand' : status === 'flagged' ? 'text-warning' : 'text-muted-foreground'
  return (
    <div data-testid={askedBack ? 'derivation-asked-back' : 'derivation-no-research'} className={LINE_WITHOUT_BOX}>
      <p className="text-foreground flex min-h-6 items-center gap-2 text-sm font-medium">
        <Glyph aria-hidden className={cn('size-5 shrink-0', tone)} />
        {t(askedBack ? 'thinking.askedBackHeadline' : readOpenWork ? 'thinking.noResearchNote' : 'thinking.noResearch')}
        {warning && JOIN + warning}
      </p>
      {(askedBack || !readOpenWork) && (
        <p className="text-muted-foreground pl-7 text-[13px] leading-[19px]">
          {t(askedBack ? 'thinking.askedBackNote' : 'thinking.noResearchNote')}
        </p>
      )}
    </div>
  )
}

export function SingleStepLine({ step: { action }, card }: { step: WorkRow; card?: CitedDocument }) {
  const t = useTranslations(chatCopy)
  const parts = workParts(t, action)
  const cited = card && isCited(card) ? citationNumbers(card) : []
  const name = card ? documentShortName(card.fileName ?? card.title, card.title) : ''
  const detail = [
    card ? documentEdition(card.fileName ?? card.title, card.title) : undefined,
    card ? documentLocation(t, card) : parts.result || undefined,
  ].filter(Boolean)
  const [citedBefore = '', citedAfter = ''] = t('thinking.singleCited').split('{markers}')
  const citedPart =
    cited.length > 0 ? (
      <>
        {citedBefore}
        <CitationMarkers numbers={cited} />
        {citedAfter}
      </>
    ) : null
  return (
    <div data-testid="derivation-single" className={cn(LINE_WITHOUT_BOX, 'grid grid-cols-[20px_minmax(0,1fr)] gap-x-2')}>
      <CheckCircle2 aria-hidden className="text-success size-5" />
      <p className="text-sm leading-5 [overflow-wrap:anywhere]">
        <span className="text-foreground flex items-start gap-1.5 font-medium">
          {isConnectorStep(action) && <StepIcon action={action} className="mt-0.5 size-4" />}
          <span className="min-w-0">{settledHead(t, action, name)}</span>
        </span>
        {(detail.length > 0 || citedPart) && (
          <span className="text-muted-foreground block text-[13px] leading-[19px]">
            {detail.join(JOIN)}
            {detail.length > 0 && citedPart && JOIN}
            {citedPart}
          </span>
        )}
      </p>
    </div>
  )
}
