'use client'

import type { JSX, ReactNode } from 'react'
import { Fragment, useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SectionLabel } from '@/components/ui/section-label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLocale, useTranslations, type Locale, type Translator } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { CrossedLimit as CrossedLimitView, DerivationReview, IntakeBuilding } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { baseKeyOf, buildingNumber, keyLabel } from '../../lib/display'
import {
  CLASS_INPUT_IDS,
  classInputValue,
  leadDerivation,
  REASON_INPUT_IDS,
  reasonInputs,
  shortLabel,
  yesNo,
} from './profile-review'

interface ClassCardProps {
  derivations: readonly DerivationReview[]
  buildings: readonly IntakeBuilding[]
  onAnswer: () => void
}

export function ClassCard({ derivations, buildings, onAnswer }: ClassCardProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const tIntake = useTranslations(projectIntakeCopy)
  const lead = leadDerivation(derivations)
  const [chosen, setChosen] = useState<string | null>(null)
  const derivation = derivations.find((candidate) => candidate.buildingId === chosen) ?? lead
  return (
    <section
      aria-label={t('class.label')}
      className="bg-card border-border flex min-w-0 flex-col justify-center gap-3 rounded-[12px] border px-4 py-4 md:px-[22px] md:py-5"
      data-testid="profile-class"
    >
      {derivation ? (
        <ClassResult
          derivation={derivation}
          onAnswer={onAnswer}
          switcher={
            derivations.length > 1 ? (
              <ToggleGroup
                type="single"
                size="sm"
                segmented
                value={derivation.buildingId}
                onValueChange={(value) => value && setChosen(value)}
                aria-label={t('class.buildings')}
                className="shrink-0"
              >
                {derivations.map((candidate) => (
                  <ToggleGroupItem
                    key={candidate.buildingId}
                    value={candidate.buildingId}
                    className="h-7 max-w-[160px] truncate px-2 text-xs"
                  >
                    {buildings.find((building) => building.id === candidate.buildingId)?.name ??
                      tIntake('derivations.building', { number: buildingNumber(candidate.buildingId) })}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : null
          }
        />
      ) : (
        <div className="flex items-center gap-4 md:gap-5">
          <ClassTile value={null} />
          <div className="min-w-0">
            <p className="text-base font-medium">{t('class.open')}</p>
            <p className="text-muted-foreground mt-1 text-[13px] leading-snug">{t('class.none')}</p>
          </div>
        </div>
      )}
    </section>
  )
}

function ClassTile({
  value,
  highRise = false,
  existing = false,
}: {
  value: number | null
  highRise?: boolean
  existing?: boolean
}): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const known = value !== null || highRise
  return (
    <div
      aria-hidden
      data-testid={existing ? 'profile-class-existing-tile' : undefined}
      className={cn(
        'flex size-[72px] shrink-0 flex-col items-center justify-center rounded-2xl md:size-[84px]',
        existing
          ? 'bg-muted text-muted-foreground border-border border'
          : known
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-muted-foreground border-border border border-dashed',
      )}
    >
      {!highRise && <span className="text-[11px] tracking-[0.06em] opacity-70">{t('class.eyebrow')}</span>}
      <span className="text-[30px] font-medium leading-none md:text-4xl">
        {highRise ? t('class.highRiseTile') : (value ?? '–')}
      </span>
    </div>
  )
}

function raisedFrom(derivation: DerivationReview): number | null {
  return derivation.shift?.existing.value ?? null
}

function inputLabel(t: Translator, locale: Locale, key: string): string {
  const id = CLASS_INPUT_IDS[baseKeyOf(key)]
  return id ? t(`class.input.${id}`) : shortLabel(keyLabel(key, locale))
}

const CHANGE_SLOT = '\u0000'

function CrossedLimit({ limit: { key, existing, planned, limit } }: { limit: CrossedLimitView }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  const shown = (value: CrossedLimitView['limit']): string => classInputValue(t, locale, key, value)
  const [before, after = ''] = t('class.shift.crossed', {
    input: inputLabel(t, locale, key),
    change: CHANGE_SLOT,
    limit: shown(limit),
  }).split(CHANGE_SLOT)
  return (
    <>
      {before}
      <span className="whitespace-nowrap" data-testid="profile-class-change">
        {t('class.shift.change', { existing: shown(existing), planned: shown(planned) })}
      </span>
      {after}
    </>
  )
}

function joined(parts: readonly ReactNode[]): ReactNode {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && ' · '}
      {part}
    </Fragment>
  ))
}

function useReason(derivation: DerivationReview): ReactNode {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  const crossed = (raisedFrom(derivation) === null ? [] : (derivation.shift?.crossed ?? [])).map((limit) => (
    <CrossedLimit key={limit.key} limit={limit} />
  ))
  if (derivation.highRise) {
    return crossed.length > 0 ? (
      <>
        {t('class.highRiseReason')} {joined(crossed)}
      </>
    ) : (
      t('class.highRiseReason')
    )
  }
  if (crossed.length > 0) return joined(crossed)
  if (derivation.value === null) {
    if (derivation.missing.length === 0) return t('class.none')
    return t('class.missing', { inputs: derivation.missing.map((key) => inputLabel(t, locale, key)).join(', ') })
  }
  return reasonInputs(derivation)
    .map(({ base, key, value }) => {
      if (base === 'units_over_400') {
        return yesNo(value) === true ? t('class.reason.unitOver400') : t('class.reason.unitOver400None')
      }
      return t(`class.reason.${REASON_INPUT_IDS[base]}`, { value: classInputValue(t, locale, key, value) })
    })
    .join(' · ')
}

function ClassResult({
  derivation,
  onAnswer,
  switcher,
}: Pick<ClassCardProps, 'onAnswer'> & { derivation: DerivationReview; switcher: ReactNode }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const reason = useReason(derivation)
  const suggestion = derivation.suggestion
  const title = derivation.highRise
    ? t('class.highRise')
    : derivation.value === null
      ? t('class.open')
      : t('class.title', { value: derivation.value })
  const unconfirmed = derivation.inputs.filter((input) => input.suggested).length
  const missingAsked = derivation.value === null && !derivation.highRise && derivation.missing.length > 0
  const existingClass = raisedFrom(derivation)

  return (
    <Collapsible open={open} onOpenChange={setOpen} data-testid={`profile-class-${derivation.buildingId}`}>
      <div
        className={cn(
          'flex gap-4 md:gap-5',
          existingClass === null ? 'items-center' : 'flex-col items-start sm:flex-row sm:items-center',
        )}
      >
        {existingClass === null ? (
          <ClassTile value={derivation.value} highRise={derivation.highRise} />
        ) : (
          <div className="flex shrink-0 items-center gap-1.5" data-testid="profile-class-shift">
            <ClassTile value={existingClass} existing />
            <ArrowRight className="text-muted-foreground size-4" aria-hidden />
            <ClassTile value={derivation.value} highRise={derivation.highRise} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <p className="text-base font-medium" data-testid="profile-class-title">
              {title}
            </p>
            {switcher}
          </div>
          {existingClass !== null && (
            <p className="text-muted-foreground mt-1 text-[13px] leading-snug" data-testid="profile-class-from">
              {t('class.shift.from', { value: existingClass })}
            </p>
          )}
          <p className="text-muted-foreground mt-1 text-[13px] leading-snug" data-testid="profile-class-reason">
            {reason}
          </p>
          {derivation.value !== null && (
            <p className="text-muted-foreground mt-0.5 text-pretty text-[13px] leading-snug">
              {derivation.citation}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {suggestion?.state === 'confirmed' && (
              <span className="text-success flex items-center gap-1.5 text-xs" data-testid="profile-class-confirmed">
                <Check className="size-3" strokeWidth={3} aria-hidden />
                {t('class.confirmed')}
              </span>
            )}
            {missingAsked && (
              <Button type="button" variant="inline" className="touch-target text-[13px]" onClick={onAnswer}>
                {t('class.answer')}
              </Button>
            )}
            {derivation.inputs.length > 0 && (
              <CollapsibleTrigger asChild>
                <Button type="button" variant="inline" className="text-muted-foreground touch-target text-[13px] font-normal">
                  {open ? t('class.howHide') : t('class.how')}
                </Button>
              </CollapsibleTrigger>
            )}
          </div>
        </div>
      </div>
      <CollapsibleContent data-testid="profile-class-working">
        <div className="border-border mt-4 space-y-2 border-t pt-3 text-[13px]">
          <SectionLabel as="p">{t('class.inputs')}</SectionLabel>
          <ul className="space-y-1">
            {derivation.inputs.map((input) => (
              <li key={input.key} className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground min-w-0 truncate">{inputLabel(t, locale, input.key)}</span>
                <span className="shrink-0 font-medium">
                  {classInputValue(t, locale, input.key, input.value)}
                  {input.suggested && (
                    <span className="text-muted-foreground font-normal"> · {t('class.suggestedMark')}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {suggestion?.state === 'suggested' && unconfirmed > 0 && (
            <p className="text-muted-foreground" data-testid="derivation-unconfirmed-inputs">
              {t('derivations.basedOnSuggested', { count: unconfirmed })}
            </p>
          )}
          <p className="text-muted-foreground text-xs">{derivation.citation}</p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
