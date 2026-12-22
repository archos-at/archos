'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { DerivationReview, IntakeView } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { baseKeyOf } from '../lib/display'
import { questionRound } from '../lib/question-round'
import { SheetSection } from './profile/building-section'
import { inputLabel } from './profile/class-card'
import { classInputValue, classOpen, confirmedCount, findings, inputOf, leadDerivation, sectionFacts } from './profile/profile-review'
import { lawName } from './profile/rules-card'
import { dialogFacts } from './project/dialog-facts'
import { projectChatHref } from './reading/reading-chat-band'
import { ASIDE_ACTION_CLASS, NoteDot, PRIMARY_ACTION_CLASS, StepFooter, StepHeading } from './setup-frame'

const CLASS_CELLS = ['escape_level_m', 'storeys_above_ground', 'use_units'] as const
const LAWS_SHOWN = 4

export function FinishedSheet({ view, projectName, onAnswer }: { view: IntakeView; projectName?: string; onAnswer: () => void }): JSX.Element {
  const t = useTranslations(projectIntakeCopy)
  const tProfile = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  const derivation = leadDerivation(view.derivations)
  const several = view.derivations.length > 1
  const openQuestions = questionRound(view).openIds.length
  const canAnswer = openQuestions > 0 && view.canDecide
  const openClasses = view.derivations.filter(classOpen)
  const facts = derivation && !classOpen(derivation) ? sectionFacts(derivation, tProfile, locale) : null
  const documents = view.counts.documentsRead + view.counts.unreadDocuments
  const values = confirmedCount(view)
  const { address } = dialogFacts(view)
  const items = findings(view.groups)
  const phase = items.find((item) => baseKeyOf(item.key) === 'project_phase')?.display
  const people = [...new Set(items.flatMap((item) => item.confirmedBy?.name ?? []))]
  const laws = (view.applicableLaw?.uses ?? []).filter((use) => use.role === 'binding' && use.applicability?.verdict !== 'check').map(lawName)
  const open = <span className="text-muted-foreground font-normal">{t('complete.sheet.open')}</span>
  const classOf = (item: DerivationReview): ReactNode =>
    item.highRise ? tProfile('class.highRise') : item.value === null ? open : tProfile('buildings.class', { value: item.value })
  const valueOf = (base: string): ReactNode => {
    const value = derivation && inputOf(derivation, base)
    return value === null || value === undefined ? open : classInputValue(tProfile, locale, base, value)
  }

  return (
    <div className="mx-auto w-full max-w-[1040px]" data-testid="intake-completed">
      <StepHeading
        title={
          <span className="flex items-center gap-3">
            <span aria-hidden className="bg-success text-background flex size-7 shrink-0 items-center justify-center rounded-full">
              <Check className="size-4" strokeWidth={3} />
            </span>
            {t(view.mode === 'closing' ? 'complete.doneClosing' : 'complete.done')}
          </span>
        }
      >
        {t('complete.sheet.lead')}
      </StepHeading>

      <div className="bg-card mt-7 rounded-surface p-3 shadow-xs">
        <div className="border-foreground/60 grid border md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="border-foreground/40 flex min-w-0 flex-col p-6 max-md:border-b md:border-r">
            {openClasses.length === 0 && facts ? (
              <>
                <SectionLabel as="h2">{t('complete.sheet.section')}</SectionLabel>
                <SheetSection
                  facts={facts}
                  label={tProfile('class.section', { count: facts.storeys })}
                  escapeLabel={tProfile('class.input.escapeLevel')}
                  className="m-auto w-full max-w-[380px]"
                />
              </>
            ) : (
              <OpenList>
                {openClasses.map((item) => (
                  <OpenPoint
                    key={item.buildingId}
                    title={
                      several
                        ? `${tProfile('class.label')} · ${view.buildings.find((building) => building.id === item.buildingId)?.name ?? ''}`
                        : tProfile('class.label')
                    }
                  >
                    {item.missing.length > 0
                      ? tProfile('class.missing', { inputs: item.missing.map((key) => inputLabel(tProfile, locale, key)).join(', ') })
                      : tProfile('class.none')}
                  </OpenPoint>
                ))}
                {openQuestions > 0 && (
                  <OpenPoint title={t('complete.sheet.questions', { count: openQuestions })}>{t('complete.doneOpenHint')}</OpenPoint>
                )}
                {openClasses.length === 0 && openQuestions === 0 && (
                  <li className="text-muted-foreground py-4 text-sm">{t('complete.sheet.nothingOpen')}</li>
                )}
                {canAnswer && openClasses.length > 0 && (
                  <li className="pt-5">
                    <Button type="button" variant="secondary" onClick={onAnswer} data-attr="intake-answer-open">
                      {t('complete.answerOpen')}
                      <ArrowRight aria-hidden />
                    </Button>
                  </li>
                )}
              </OpenList>
            )}
          </div>

          <dl className="[&>*]:border-foreground/40 grid grid-cols-2 content-start [&>*]:border-b [&>*:last-child]:border-b-0">
            <Cell wide label={t('complete.sheet.project')}>
              <span className="text-xl leading-snug">{projectName ?? open}</span>
            </Cell>
            <Cell wide label={t('complete.sheet.address')}>{address ?? open}</Cell>
            {several ? (
              <Cell wide label={tProfile('class.label')}>
                <ul className="space-y-1">
                  {view.derivations.map((item) => (
                    <li key={item.buildingId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate font-normal">{view.buildings.find((building) => building.id === item.buildingId)?.name}</span>
                      <span className="shrink-0">{classOf(item)}</span>
                    </li>
                  ))}
                </ul>
              </Cell>
            ) : (
              <>
                <Cell left label={tProfile('class.label')}>{derivation ? classOf(derivation) : open}</Cell>
                {CLASS_CELLS.map((base, index) => (
                  <Cell key={base} left={index % 2 === 1} label={inputLabel(tProfile, locale, base)}>
                    {valueOf(base)}
                  </Cell>
                ))}
              </>
            )}
            <Cell wide={!phase} left={Boolean(phase)} label={t('complete.sheet.documents')}>
              {t('complete.sheet.documentCount', { count: documents })}
            </Cell>
            {phase && <Cell label={t('complete.sheet.phase')}>{phase}</Cell>}
            {laws.length > 0 && (
              <Cell wide label={t('complete.sheet.law')}>
                {laws.slice(0, LAWS_SHOWN).join(' · ')}
                {laws.length > LAWS_SHOWN && ` · +${laws.length - LAWS_SHOWN}`}
              </Cell>
            )}
            {people.length > 0 && <Cell left className="border-b-0!" label={t('complete.sheet.people')}>{people.join(', ')}</Cell>}
            <Cell wide={people.length === 0} label={t('complete.sheet.values', { count: values })}>
              <span className="flex items-center gap-2">
                <Check className="text-success size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
                {t('complete.sheet.inBriefing')}
              </span>
            </Cell>
          </dl>
        </div>
      </div>

      <StepFooter
        attention={openQuestions > 0}
        note={openQuestions > 0 ? t('complete.sheet.stillOpen', { count: openQuestions }) : t('complete.sheet.later')}
        aside={
          canAnswer &&
          openClasses.length === 0 && (
            <button type="button" className={ASIDE_ACTION_CLASS} onClick={onAnswer} data-attr="intake-answer-open">
              {t('complete.answerOpen')}
            </button>
          )
        }
        primary={
          <Button asChild className={PRIMARY_ACTION_CLASS} data-attr="intake-open-project">
            <Link href={projectChatHref(view.projectId)} replace>
              {t('complete.openProject')}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        }
      />
    </div>
  )
}

function OpenList({ children }: { children: ReactNode }): JSX.Element {
  const t = useTranslations(projectIntakeCopy)
  return (
    <>
      <SectionLabel as="h2">{t('complete.sheet.stillOpenHeading')}</SectionLabel>
      <ul className="mt-2">{children}</ul>
    </>
  )
}

function OpenPoint({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <li className="border-border/70 flex gap-3.5 border-t py-4 first:border-t-0">
      <span className="mt-2">
        <NoteDot />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="text-muted-foreground block text-pretty text-sm">{children}</span>
      </span>
    </li>
  )
}

function Cell({ label, wide = false, left = false, className, children }: { label: string; wide?: boolean; left?: boolean; className?: string; children: ReactNode }): JSX.Element {
  return (
    <div className={cn('min-w-0 px-4 py-3', wide && 'col-span-2', left && 'border-foreground/40 border-r', className)}>
      <SectionLabel as="dt">{label}</SectionLabel>
      <dd className="mt-0.5 break-words text-[15px] font-medium">{children}</dd>
    </div>
  )
}
