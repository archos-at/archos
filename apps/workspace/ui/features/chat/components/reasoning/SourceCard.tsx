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
import { operationWording } from '../../lib/workspace-operations'

const SIGNAL_ICON: Record<SourceSignal, LucideIcon> = {
  law: Scale,
  project: FileText,
  office: Archive,
  auto: Globe,
  model: Ruler,
}

const RoundLoci: FC<{ loci: RoundLocus[]; marked: boolean; repeatLabel: string }> = ({
  loci,
  marked,
  repeatLabel,
}) => {
  const t = useTranslations(chatCopy)
  const named = loci.flatMap((locus) => {
    const label = locus.detail ? locusLabel(t, locus.detail) : ''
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

export const UNCITED_DIM = 'opacity-75'

export const SourceCard: FC<{
  document: CitedDocument
  live?: boolean
  loci?: RoundLocus[]
  link?: CardLink
  brief?: boolean
  onSelect?: () => void
}> = ({ document: doc, live = false, loci, link, brief = false, onSelect }) => {
  const t = useTranslations(chatCopy)
  const tabLabel = documentTabLabel(doc, t)
  const Icon = SIGNAL_ICON[KIND_TO_SIGNAL[doc.kind]]
  const used = isCited(doc)
  const numbers = citationNumbers(doc)
  const allRepeat = !!loci && loci.length > 0 && loci.every((locus) => locus.repeat)
  const showAuthority = !!doc.authority && !labelNamesAuthority(tabLabel, doc.authority)
  const fileName = doc.fileName ?? doc.title
  const edition = documentEdition(fileName, doc.title)
  const named = edition ? { ...doc, title: documentShortName(fileName, doc.title) } : doc
  const location = loci
    ? loci.flatMap((locus) => (locus.detail ? [locusLabel(t, locus.detail)] : [])).filter(Boolean).join(', ')
    : (documentLocation(t, doc) ?? '')
  const locationDetail = loci ? undefined : documentLocationDetail(t, doc)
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
      className={cn('absolute inset-0 cursor-pointer rounded-control outline-none', FOCUS_RING)}
    />
  )
  const markers = numbers.length > 0 && (
    <span
      data-source-card-markers=""
      className="text-foreground relative z-10 ml-auto shrink-0 text-[15px] font-medium tabular-nums"
      onClick={(event) => event.stopPropagation()}
    >
      <CitationMarkers numbers={numbers} />
    </span>
  )
  const sheet = cn(
    'bg-card relative min-w-0 flex-1 rounded-surface px-3 shadow-xs',
    !used && !live && 'border-base border bg-transparent shadow-none',
    !used && !live && link !== 'receded' && UNCITED_DIM,
    link === 'selected' && 'ring-foreground ring-1'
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
            : 'py-2.5 hyphens-auto [overflow-wrap:break-word] [hyphenate-limit-chars:10_4_4]'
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

        {!brief && (location || allRepeat || numbers.length > 0) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] leading-[19px]">
            {location && (
              <span
                className="text-muted-foreground tabular-nums"
                title={locationDetail}
              >
                {loci ? (
                  <RoundLoci
                    loci={loci}
                    marked={!allRepeat}
                    repeatLabel={t('thinking.node.roundDocRepeat')}
                  />
                ) : (
                  location
                )}
              </span>
            )}
            {/* A round that only re-fetched what it already had states THAT:
                the turn aggregate is identical on every repeat of the same
                file, which made a re-read indistinguishable from a new fetch. */}
            {allRepeat && (
              <span className="text-muted-foreground italic">
                {t('thinking.node.roundDocRepeat')}
              </span>
            )}
            {/* Which markers in the answer this document carries — the link
                between "what was read" and "what was used". */}
            {/* The answer's own marker: it peeks the passage and opens the
                document at its page, as the `[N]` in the prose does. Its press
                stays its own: the card's tap links the rows of the calls, and
                a press on the marker (or inside the peek and the viewer it
                opens, which bubble through React's tree from their portals)
                is not a tap on the card. */}
            {markers}
          </div>
        )}
        {brief && markers}
        {/* "abgerufen, nicht zitiert" is a claim about the FINISHED answer, so
            it waits for the turn to land. Said to a screen reader; the dashed
            hairline says it to the eye. */}
        {!used && !live && <span className="sr-only">{t('thinking.readNotUsed')}</span>}
      </div>
    </div>
  )
}

const WorkspaceRead: FC<{ operation: string; title?: string }> = ({ operation, title }) => {
  const t = useTranslations(chatCopy)
  const wording = operationWording({ verb: 'workspace', target: operation })
  return (
    <>
      <p className="text-foreground line-clamp-2 text-sm leading-snug">
        {wording
          ? t(`thinking.work.operation.${wording.phrase}.done`)
          : t('thinking.node.workspaceRead')}
      </p>
      {title ? (
        <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">{title}</p>
      ) : (
        !wording && <p className="text-muted-foreground mt-0.5 truncate font-mono text-xs">{operation}</p>
      )}
    </>
  )
}

export const BareSourceCard: FC<{
  name: string
  title?: string
  loci?: RoundLocus[]
  workspace?: boolean
}> = ({ name, title, loci, workspace }) => {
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
          <WorkspaceRead operation={name} {...(title ? { title } : {})} />
        ) : (
          <p className="text-foreground line-clamp-2 text-sm leading-snug">{name}</p>
        )}
        {loci && loci.length > 0 && (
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
              marked={!allRepeat}
              repeatLabel={t('thinking.node.roundDocRepeat')}
            />
          </div>
        )}
      </div>
    </div>
  )
}
