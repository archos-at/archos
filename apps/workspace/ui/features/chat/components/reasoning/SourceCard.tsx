import { Fragment, type FC } from 'react'
import { Scale, FileText, Archive, Globe, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { AuthorityTag, labelNamesAuthority } from '../AuthorityTag'
import { KIND_TO_SIGNAL, type SourceSignal } from '@/lib/source-kinds'
import {
  citationNumbers,
  documentTabLabel,
  isCited,
  type CitedDocument,
} from '../../lib/citations'
import type { RoundLocus } from '../../lib/retrieval-rounds'
import { Ruler } from 'lucide-react'
import { SourcePreviewChip } from '../SourcePreview'
import { CitationMarkers } from '../CitationMarker'
import { documentEdition, documentShortName } from '../../lib/document-names'
import { documentLocation, documentLocationDetail, locusLabel } from '../../lib/derivation-basis'
import { isConnectorStep, operationPhrase } from '../../lib/workspace-operations'
import { StepIcon } from './StepIcon'

const SHOWN_MARKERS = 3

const SIGNAL_ICON: Record<SourceSignal, LucideIcon> = {
  law: Scale,
  project: FileText,
  office: Archive,
  auto: Globe,
  model: Ruler,
}

const RoundLoci: FC<{ loci: RoundLocus[]; fileName: string; marked: boolean; repeatLabel: string }> = ({
  loci,
  fileName,
  marked,
  repeatLabel,
}) => {
  const t = useTranslations(chatCopy)
  const named = loci.flatMap((locus) => {
    const label = locus.detail ? locusLabel(t, locus.detail, fileName) : ''
    return label ? [{ label, repeat: locus.repeat }] : []
  })
  if (named.length === 0) return null
  return (
    <span className="tabular-nums">
      {named.map((locus, i) => (
        <Fragment key={`${locus.label}-${i}`}>
          {i > 0 && ', '}
          {locus.label}
          {marked && locus.repeat && (
            <span className="text-muted-foreground italic"> ({repeatLabel})</span>
          )}
        </Fragment>
      ))}
    </span>
  )
}

export type CardLink = 'selected' | 'linked' | 'receded'

export const RECEDED = 'opacity-60'

const ON_PHONE_A_ROW = 'phone:-mx-2 phone:rounded-control phone:border-0 phone:bg-transparent phone:px-2 phone:shadow-none'

const ON_PHONE_MARKERS_AT_THE_END = 'phone:grid phone:grid-cols-[minmax(0,1fr)_auto] phone:gap-x-3 phone:[&>*]:col-start-1'

export const UNCITED_DIM = 'opacity-75'

export const SourceCard: FC<{
  document: CitedDocument
  live?: boolean
  loci?: RoundLocus[]
  link?: CardLink
  brief?: boolean
  onSelect?: () => void
}> = ({ document: doc, live = false, loci, link, brief: folded = false, onSelect }) => {
  const t = useTranslations(chatCopy)
  const tabLabel = documentTabLabel(doc, t)
  const Icon = SIGNAL_ICON[KIND_TO_SIGNAL[doc.kind]]
  const used = isCited(doc)
  const numbers = citationNumbers(doc)
  const allRepeat = !!loci && loci.length > 0 && loci.every((locus) => locus.repeat)
  const brief = folded || allRepeat
  const showAuthority = !!doc.authority && !labelNamesAuthority(tabLabel, doc.authority)
  const fileName = doc.fileName ?? doc.title
  const edition = documentEdition(fileName, doc.title)
  const named = edition ? { ...doc, title: documentShortName(fileName, doc.title) } : doc
  const location = loci
    ? loci.flatMap((locus) => (locus.detail ? [locusLabel(t, locus.detail, fileName)] : [])).filter(Boolean).join(', ')
    : (documentLocation(t, doc) ?? '')
  const locationDetail = loci ? location : documentLocationDetail(t, doc)
  const kind = showAuthority ? (
    <AuthorityTag authority={doc.authority} label={tabLabel} />
  ) : (
    <Icon className="size-3 shrink-0" style={{ color: `var(--source-${doc.tint})` }} aria-hidden="true" />
  )
  const toggle = onSelect && (
    <button
      type="button"
      aria-pressed={link === 'selected'}
      aria-label={t('thinking.node.cardLink', {
        name: [named.title, edition].filter(Boolean).join(', '),
      })}
      data-source-card-toggle=""
      className={cn('absolute inset-0 cursor-pointer rounded-control', FOCUS_RING)}
    />
  )
  const shown = numbers.slice(0, SHOWN_MARKERS)
  const markers = numbers.length > 0 && (
    <span
      data-source-card-markers=""
      className={cn(
        'text-foreground relative z-10 inline-flex shrink-0 items-center text-[15px] font-medium tabular-nums',
        brief ? '-my-0.5 ml-auto' : 'phone:col-start-2! phone:row-span-4 phone:row-start-1 phone:mt-0 phone:self-center mt-1.5 -ml-0.5'
      )}
      onClick={(event) => event.stopPropagation()}
    >
      <CitationMarkers numbers={shown} />
      {numbers.length > shown.length && (
        <span className="text-muted-foreground ml-1 text-xs">+{numbers.length - shown.length}</span>
      )}
    </span>
  )
  const sheet = cn(
    'bg-card relative min-w-0 flex-1 rounded-surface px-3 shadow-xs',
    !used && !live && 'border-base border bg-transparent shadow-none',
    !used && !live && link !== 'receded' && UNCITED_DIM,
    ON_PHONE_A_ROW,
    link === 'selected' && 'ring-foreground phone:bg-muted ring-1 phone:ring-0'
  )

  return (
    <div
      role="listitem"
      data-source-card
      data-brief={brief ? '' : undefined}
      data-link={link}
      onClick={onSelect}
      className={cn(
        'duration-quick flex min-w-0 flex-col transition-opacity ease-out motion-reduce:transition-none',
        link === 'receded' && RECEDED
      )}
    >
      {/* The kind is the card's first line: its glyph in the kind's hue,
          its word in muted ink. A document read but never cited lies flat on
          the desk with its hairline; the one the reader tapped wears a full
          outline. In a folded step the card is one line, glyph, name and
          markers; both forms are one tree, so the toggle keeps its focus when
          a press opens the step and the card grows. */}
      <div
        title={brief ? tabLabel : undefined}
        className={cn(
          sheet,
          brief
            ? 'flex items-center gap-2 py-2'
            : cn(ON_PHONE_MARKERS_AT_THE_END, 'py-2.5 hyphens-auto [overflow-wrap:break-word] [hyphenate-limit-chars:10_4_4]')
        )}
      >
        {brief ? (
          kind
        ) : (
          <span
            data-source-kind=""
            className="text-muted-foreground mb-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-4 font-medium"
          >
            {/* "RIS" carries the provenance in TEXT, so a badge replaces the
                glyph (colour is never the only carrier). */}
            {kind}
            <span className="truncate">{tabLabel}</span>
          </span>
        )}
        {brief && <span className="sr-only">{tabLabel}</span>}

        {/* The keyboard's way to the card's own toggle: a real button under the
            content, named by the document as the card names it, pressed while the card is the
            selection. The chip and the markers sit above it (`relative z-10`),
            so it wraps neither; a press anywhere else on the card lands on it,
            and its click bubbles to the card like any other tap there. */}
        {toggle}

        {/* The card IS the citation — clicking it opens the document at the
            page the answer used, exactly as the chip under the answer does. */}
        <SourcePreviewChip
          citation={{ document: named }}
          variant="card"
          detail="name-only"
          className={cn(
            'relative z-10 border-0 bg-transparent p-0 shadow-none hover:bg-transparent pointer-coarse:-my-2 pointer-coarse:min-h-11 pointer-coarse:items-center focus-visible:ring-offset-card',
            brief && 'min-w-0 shrink [&_span[title]]:line-clamp-1 [&_span[title]]:[word-break:break-all]'
          )}
        />
        {!brief && edition && <p className="text-muted-foreground text-[13px] leading-[19px]">{edition}</p>}

        {!brief && location && (
          <p className="text-muted-foreground mt-1.5 line-clamp-1 text-[13px] leading-[19px] tabular-nums" title={locationDetail}>
            {loci ? <RoundLoci loci={loci} fileName={fileName} marked repeatLabel={t('thinking.node.roundDocRepeat')} /> : location}
          </p>
        )}
        {/* A re-read says THAT, with its places on hover: the turn aggregate is
            identical on every repeat of the same file, which made a re-read
            indistinguishable from a new fetch. */}
        {brief && allRepeat && (
          <span
            className="text-muted-foreground shrink-0 text-[13px] italic"
            title={[t('thinking.node.roundDocRepeat'), location].filter(Boolean).join(': ')}
          >
            <span aria-hidden>{t('thinking.node.roundDocReread')}</span>
            <span className="sr-only">{t('thinking.node.roundDocRepeat')}</span>
          </span>
        )}
        {!brief && markers}
        {brief && !allRepeat && markers}
        {/* "abgerufen, nicht zitiert" is a claim about the FINISHED answer, so
            it waits for the turn to land. Said to a screen reader; the plain
            outline and the dimming say it to the eye. */}
        {!used && !live && <span className="sr-only">{t('thinking.readNotUsed')}</span>}
      </div>
    </div>
  )
}

const WorkspaceRead: FC<{ operation: string; title?: string; connectorId?: string }> = ({ operation, title, connectorId }) => {
  const t = useTranslations(chatCopy)
  const read = { verb: 'workspace', status: 'ok', target: operation, title, connectorId } as const
  if (isConnectorStep(read))
    return (
      <p className="text-foreground flex items-start gap-2 text-sm leading-snug">
        <StepIcon action={read} className="mt-0.5 size-4" />
        <span className="line-clamp-2 min-w-0">{operationPhrase(t, read, 'done')}</span>
      </p>
    )
  return (
    <>
      <p className="text-foreground line-clamp-2 text-sm leading-snug">
        {operationPhrase(t, { verb: 'workspace', target: operation }, 'done') ?? t('thinking.node.workspaceRead')}
      </p>
      {title && <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">{title}</p>}
    </>
  )
}

export const BareSourceCard: FC<{
  name: string
  title?: string
  loci?: RoundLocus[]
  workspace?: boolean
  connectorId?: string
}> = ({ name, title, loci, workspace, connectorId }) => {
  const t = useTranslations(chatCopy)
  const allRepeat = !!loci && loci.length > 0 && loci.every((locus) => locus.repeat)
  return (
    <div role="listitem" data-source-card className="flex min-w-0 flex-col">
      <div
        className={cn(
          'border-base min-w-0 flex-1 rounded-surface border px-3 py-2.5',
          UNCITED_DIM
        )}
      >
        {workspace ? (
          <WorkspaceRead operation={name} title={title} connectorId={connectorId} />
        ) : (
          <p className="text-foreground line-clamp-2 text-sm leading-snug">{name}</p>
        )}
        {loci && (allRepeat || loci.some((locus) => locus.detail)) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {/* No hit tally to stand in for: a bare slot has no card, so the
                pill appears only when there is a repeat to declare. */}
            {allRepeat && (
              <span className="bg-muted text-muted-foreground inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium italic">
                {t('thinking.node.roundDocRepeat')}
              </span>
            )}
            <RoundLoci
              loci={loci}
              fileName={name}
              marked={!allRepeat}
              repeatLabel={t('thinking.node.roundDocRepeat')}
            />
          </div>
        )}
      </div>
    </div>
  )
}
