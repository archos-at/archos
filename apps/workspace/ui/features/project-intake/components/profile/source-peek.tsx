'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { Calculator, MapPin, UserRound } from 'lucide-react'
import { Chip, ChipLabel } from '@/components/ui/chip'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import { SectionLabel } from '@/components/ui/section-label'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { pageForReader } from '@/lib/documents/text-file-name'
import { useHoverPopover } from '@/hooks/use-hover-popover'
import { useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import type { ProfileEvidence, Suggestion } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { EvidenceChips } from '../evidence-chips'
import { distinctSources } from './confidence'
import { hasExcerpt, type DocumentEvidence } from './excerpt-loader'
import { PageExcerpt } from './page-excerpt'
import { documentName } from './profile-review'

export function leadEvidence(evidence: readonly ProfileEvidence[]): ProfileEvidence | null {
  return (
    evidence.find(hasExcerpt) ??
    evidence.find((entry) => entry.kind === 'document') ??
    evidence.find((entry) => entry.kind !== 'person') ??
    evidence[0] ??
    null
  )
}

const CHIP_CLASS = 'h-7 max-w-full rounded-md px-2 text-xs pointer-coarse:h-8'

type EnteredBy = Suggestion['confirmedBy']

export function SourcePeek({
  evidence,
  label,
  enteredBy,
}: {
  evidence: readonly ProfileEvidence[]
  label: string
  enteredBy?: EnteredBy
}): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const lead = leadEvidence(evidence)
  if (!lead) return <span className="text-muted-foreground text-xs">{t('source.none')}</span>
  const more = Math.max(0, distinctSources(evidence) - 1)
  if (lead.kind !== 'document') return <OtherSource evidence={lead} more={more} enteredBy={enteredBy} />
  return <DocumentSource lead={lead} evidence={evidence} label={label} more={more} />
}

function OtherSource({
  evidence,
  more,
  enteredBy,
}: {
  evidence: Exclude<ProfileEvidence, DocumentEvidence>
  more: number
  enteredBy: EnteredBy
}): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const entered = enteredBy?.you
    ? t('source.enteredByYou')
    : enteredBy?.name
      ? t('source.enteredBy', { name: enteredBy.name })
      : t('source.entered')
  const [Icon, text, title] =
    evidence.kind === 'geocoder'
      ? [MapPin, t('source.geocoder'), evidence.label]
      : evidence.kind === 'register'
        ? [MapPin, t('source.register'), evidence.label]
        : evidence.kind === 'derivation'
          ? [Calculator, t('source.derivation'), evidence.citation]
          : [UserRound, entered, entered]
  return (
    <Chip variant="muted" className={CHIP_CLASS} title={title}>
      <Icon aria-hidden />
      <ChipLabel>{text}</ChipLabel>
      {more > 0 && <span className="tabular-nums">{t('source.more', { count: more })}</span>}
    </Chip>
  )
}

function DocumentSource({
  lead,
  evidence,
  label,
  more,
}: {
  lead: DocumentEvidence
  evidence: readonly ProfileEvidence[]
  label: string
  more: number
}): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const peek = useHoverPopover()
  const [clickedPinned, setClickedPinned] = useState(false)
  const pinned = clickedPinned && peek.open
  const name = documentName(lead.fileName)
  const page = pageForReader(lead.fileName, lead.page)
  const text = page === undefined ? t('source.documentNoPage', { name }) : t('source.document', { name, page })
  const triggerProps = {
    ...peek.triggerProps,
    onClick: () => {
      peek.triggerProps.onClick()
      setClickedPinned(!pinned)
    },
  }
  const documents = evidence.filter((entry) => entry.kind === 'document')
  return (
    <>
      <Chip asChild interactive variant="muted" className={cn(CHIP_CLASS, 'aria-expanded:bg-primary aria-expanded:text-primary-foreground')}>
        <button data-attr="source-peek" type="button" aria-label={t('source.chipAria', { label, source: text })} data-testid="source-peek" {...triggerProps}>
          <ChipLabel>{text}</ChipLabel>
          {more > 0 && <span className="tabular-nums">{t('source.more', { count: more })}</span>}
        </button>
      </Chip>
      <HoverPeekPanel peek={peek} className="w-80 space-y-2 p-2.5">
        <div data-testid="source-peek-panel" className="space-y-2">
          {hasExcerpt(lead) && <PageExcerpt evidence={lead} className="max-w-none" />}
          <p className="text-muted-foreground px-0.5 text-xs leading-relaxed">„{passageInWords(lead.fileName, lead.quote)}“</p>
          {pinned ? (
            <div className="space-y-1.5 px-0.5">
              <SectionLabel as="p">{t('source.open')}</SectionLabel>
              <EvidenceChips evidence={documents} />
            </div>
          ) : (
            <p className="text-muted-foreground px-0.5 text-[11px]">{t('source.pinHint')}</p>
          )}
        </div>
      </HoverPeekPanel>
    </>
  )
}
