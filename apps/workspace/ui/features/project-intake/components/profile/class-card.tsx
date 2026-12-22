'use client'

import type { JSX, ReactNode } from 'react'
import { Fragment, useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations, type Locale, type Translator } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import type { CrossedLimit as CrossedLimitView, DerivationReview } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { baseKeyOf, keyLabel } from '../../lib/display'
import { NoteDot } from '../setup-frame'
import { BuildingSection } from './building-section'
import {
  CLASS_INPUT_IDS,
  classInputValue,
  classOpen,
  REASON_INPUT_IDS,
  reasonInputs,
  sectionFacts,
  shortLabel,
  yesNo,
} from './profile-review'

interface ClassCardProps {
  derivation: DerivationReview | null
  building: string | null
  onAnswer?: () => void
}

export function ClassCard({ derivation, building, onAnswer }: ClassCardProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  return (
    <section
      aria-label={t('class.label')}
      className="bg-card min-w-0 rounded-surface p-5 shadow-xs"
      data-testid="profile-class"
    >
      <SectionLabel as="h2">{building ? `${t('class.label')} · ${building}` : t('class.label')}</SectionLabel>
      {derivation ? (
        <ClassResult key={derivation.buildingId} derivation={derivation} onAnswer={onAnswer} />
      ) : (
        <OpenHead note={t('class.none')} />
      )}
    </section>
  )
}

function OpenHead({ note }: { note: string }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  return (
    <div className="mt-4 flex items-center gap-4">
      <span aria-hidden className="border-strong text-muted-foreground flex size-16 shrink-0 items-center justify-center rounded-surface border border-dashed text-2xl">
        –
      </span>
      <div className="min-w-0">
        <p className="text-xl font-medium" data-testid="profile-class-title">
          <span className="sr-only">{t('class.label')} </span>
          {t('class.stillOpen')}
        </p>
        <p className="text-muted-foreground mt-0.5 text-pretty text-sm">{note}</p>
      </div>
    </div>
  )
}

function raisedFrom(derivation: DerivationReview): number | null {
  return derivation.shift?.existing.value ?? null
}

export function inputLabel(t: Translator, locale: Locale, key: string): string {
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

export function useReason(derivation: DerivationReview): ReactNode {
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

function OpenInputs({ derivation }: { derivation: DerivationReview }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  return (
    <ul className="divide-border/70 mt-4 divide-y text-[15px]" data-testid="profile-class-missing">
      {reasonInputs(derivation).map(({ key, value }) => (
        <li key={key} className="flex min-h-9 items-center gap-3 py-1">
          <Check className="text-success size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
          <span className="min-w-0 flex-1">{inputLabel(t, locale, key)}</span>
          <span className="shrink-0 font-medium">{classInputValue(t, locale, key, value)}</span>
        </li>
      ))}
      {derivation.missing.map((key) => (
        <li key={key} className="flex min-h-9 items-center gap-3 py-1">
          <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center">
            <NoteDot />
          </span>
          <span className="text-muted-foreground min-w-0 flex-1">{inputLabel(t, locale, key)}</span>
          <span className="text-warning shrink-0 font-medium">{t('findings.missing')}</span>
        </li>
      ))}
    </ul>
  )
}

function ClassResult({ derivation, onAnswer }: { derivation: DerivationReview; onAnswer?: () => void }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const reason = useReason(derivation)
  const { suggestion } = derivation
  const unconfirmed = derivation.inputs.filter((input) => input.suggested).length
  const existingClass = raisedFrom(derivation)
  const isOpen = classOpen(derivation)
  const drawing = isOpen ? null : sectionFacts(derivation, t, locale)
  const explainsEscape = drawing?.escapeText != null || derivation.missing.some((key) => baseKeyOf(key) === 'escape_level_m')

  return (
    <Collapsible open={open} onOpenChange={setOpen} data-testid={`profile-class-${derivation.buildingId}`}>
      {isOpen ? (
        <>
          <OpenHead note={derivation.missing.length > 0 ? t('class.openUntil', { count: derivation.missing.length }) : t('class.none')} />
          {derivation.missing.length > 0 && <OpenInputs derivation={derivation} />}
        </>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-3">
            <div className="flex items-center gap-2.5">
              {existingClass !== null && (
                <span className="flex items-center gap-2.5" data-testid="profile-class-shift">
                  <span className="text-muted-foreground text-3xl font-medium leading-none" data-testid="profile-class-existing-tile">
                    <span className="sr-only">{t('class.eyebrow')}</span>
                    {existingClass}
                  </span>
                  <ArrowRight className="text-muted-foreground size-4" aria-hidden />
                </span>
              )}
              <p
                className={cn('font-medium', derivation.highRise ? 'text-3xl leading-tight' : 'text-[72px] leading-none')}
                data-testid="profile-class-title"
              >
                {derivation.highRise ? (
                  t('class.highRise')
                ) : (
                  <>
                    <span className="sr-only">{t('class.title', { value: derivation.value ?? '' })}</span>
                    <span aria-hidden>{derivation.value}</span>
                  </>
                )}
              </p>
            </div>
            {derivation.highRise && <p className="text-muted-foreground mt-1.5 text-[15px]">{t('class.noClass')}</p>}
            {suggestion?.state === 'confirmed' ? (
              <Chip variant="success" className="mt-3 rounded-control" data-testid="profile-class-confirmed">
                <Check strokeWidth={3} aria-hidden />
                {t('class.confirmed')}
              </Chip>
            ) : (
              <Chip variant="warning" className="mt-3 rounded-control">
                {t('class.suggested')}
              </Chip>
            )}
          </div>
          {drawing && <BuildingSection facts={drawing} label={t('class.section', { count: drawing.storeys })} className="-mt-3 w-[190px] min-w-0 shrink" />}
        </div>
      )}
      {existingClass !== null && (
        <p className="text-muted-foreground mt-3 text-sm" data-testid="profile-class-from">
          {t('class.shift.from', { value: existingClass })}
        </p>
      )}
      {(!isOpen || derivation.missing.length > 0) && (
        <p className={cn('mt-3 text-pretty text-[15px]', isOpen && 'sr-only')} data-testid="profile-class-reason">
          {reason}
        </p>
      )}
      {explainsEscape && (
        <p className="text-muted-foreground mt-2 text-pretty text-sm">
          {drawing?.escapeText != null && <span aria-hidden className="bg-warning mr-2 inline-block h-0.5 w-3.5 align-middle" />}
          <span className="text-foreground font-medium">{t('class.input.escapeLevel')}</span>
          {t('class.escapeMeans')}
        </p>
      )}
      <p className="text-muted-foreground mt-2 text-sm empty:hidden">
        {!isOpen && suggestion?.state === 'suggested' && unconfirmed > 0 && (
          <span data-testid="derivation-unconfirmed-inputs">{t('derivations.basedOnSuggested', { count: unconfirmed })} </span>
        )}
        {derivation.inputs.length > 0 && (
          <CollapsibleTrigger asChild>
            <Button type="button" variant="inline" className="touch-target text-sm">
              {open ? t('class.howHide') : t('class.how')}
            </Button>
          </CollapsibleTrigger>
        )}
      </p>
      {isOpen && derivation.missing.length > 0 && onAnswer && (
        <Button type="button" variant="secondary" className="mt-4 h-10 w-full" onClick={onAnswer}>
          {t('class.answer')}
          <ArrowRight aria-hidden />
        </Button>
      )}
      <CollapsibleContent data-testid="profile-class-working">
        <div className="border-border mt-4 space-y-2 border-t pt-3 text-sm">
          <SectionLabel as="p">{t('class.inputs')}</SectionLabel>
          <ul className="space-y-1">
            {derivation.inputs.map((input) => (
              <li key={input.key} className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground min-w-0 truncate">{inputLabel(t, locale, input.key)}</span>
                <span className="shrink-0 font-medium">
                  {classInputValue(t, locale, input.key, input.value)}
                  {input.suggested && <span className="text-muted-foreground font-normal"> · {t('class.suggestedMark')}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">{derivation.citation}</p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
