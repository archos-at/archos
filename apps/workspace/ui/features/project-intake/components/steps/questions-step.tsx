'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import { ArrowRight, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useLocale, useTranslations, type Locale } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import type { IntakeView } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { displayValue } from '../../lib/display'
import { questionRound, type RoundEntry } from '../../lib/question-round'
import { InterviewSection } from '../question-section'
import type { QuestionPosition, RoundFooter } from '../questions/question-shell'
import { ContradictionQuestion, NeedQuestion, RequestQuestion, useContradictionTitle } from '../questions/round-questions'
import { MANY_QUESTIONS, RoundList } from '../questions/round-list'
import { currentRow, nextOpenRow, useRoundMemory, type RoundRow } from '../questions/use-round-memory'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter, StepHeading } from '../setup-frame'
import type { SetupStepProps } from './types'

export { questionRound, type QuestionRound } from '../../lib/question-round'

const isDecisive = (entry: RoundEntry): boolean =>
  entry.kind === 'need' ? entry.need.decisive : entry.kind === 'contradiction' && entry.contradiction.decisive

function placeOf(view: IntakeView, locale: Locale): string | null {
  const register = view.locationRegister
  if (!register?.federalState) return null
  const federalState = displayValue('federal_state', register.federalState, locale)
  const municipality = register.municipality
  return municipality && municipality.localeCompare(federalState, 'de', { sensitivity: 'base' }) !== 0 ? `${municipality}, ${federalState}` : federalState
}

export function QuestionsStep({ view, canDecide, busy, canUpload, onDecide, onFiles, onNext }: SetupStepProps): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  const isMobile = useIsMobile()
  const round = questionRound(view)
  const contradictionTitle = useContradictionTitle()
  const labelOf = (entry: RoundEntry): string =>
    entry.kind === 'need' ? entry.need.label : entry.kind === 'request' ? entry.request.label : contradictionTitle(entry.contradiction)
  const { rows, markDone } = useRoundMemory(round.entries, round.settled, labelOf)
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [putOff, setPutOff] = useState<ReadonlySet<string>>(() => new Set())
  const [moreOpen, setMoreOpen] = useState(false)
  const current = currentRow(rows, chosenId, putOff)
  const reading = view.status === 'reading' || (view.status === 'waiting' && view.counts.unreadDocuments > 0)
  const place = placeOf(view, locale)

  const done = rows.filter((row) => row.done).length
  const total = rows.length
  const progress = { done, total, label: t('progress', { done, total }) }
  const footer: RoundFooter = {
    progress,
    rest: onNext && (
      <button type="button" className={ASIDE_ACTION_CLASS} onClick={onNext} data-attr="intake-questions-rest">
        {t('rest')}
      </button>
    ),
  }
  const named = view.buildings.length > 1 ? view.buildings : []
  const buildingOf = (row: RoundRow): string | null => named.find((building) => building.id === row.buildingId)?.name ?? null

  const note: ReactNode = view.setupPublished === false ? (
    <p className="flex gap-1.5" data-testid="questions-unpublished-note" role="status">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {t('unpublishedNote')}
    </p>
  ) : reading ? (
    <p className="flex gap-1.5" data-testid="questions-reading-note" role="status">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {t('readingNote')}
    </p>
  ) : view.mode === 'closing' ? (
    <p className="flex gap-1.5" data-testid="questions-closing-note" role="status">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {t('closingNote')}
    </p>
  ) : null

  const more =
    round.more.length > 0 && canDecide ? (
      <Button
        type="button"
        variant="link"
        className="text-muted-foreground hover:text-foreground h-auto touch-target gap-2 p-0 text-[15px] font-normal md:text-[13px]"
        onClick={() => setMoreOpen(true)}
      >
        {t('more')}
        <CountPill count={round.more.length} />
      </Button>
    ) : null

  const whyOf = (entry: RoundEntry): string => {
    if (entry.kind === 'need') return entry.need.decisive ? t('why.decisive') : t('why.register')
    if (entry.kind === 'request') return place ? t('why.location', { place }) : t('why.locationUnknown')
    return entry.contradiction.decisive ? t('why.decisive') : t('why.contradiction')
  }

  const ask = (row: RoundRow & { entry: RoundEntry }): JSX.Element => {
    const position: QuestionPosition = {
      index: rows.findIndex((candidate) => candidate.id === row.id) + 1,
      total,
      why: whyOf(row.entry),
      decisive: isDecisive(row.entry),
      building: buildingOf(row),
    }
    const shared = {
      position,
      footer,
      canDecide,
      busy,
      onDecide,
      onFiles: canUpload ? onFiles : undefined,
      onDone: (value: string) => markDone(row.id, value),
      onPutOff: () => {
        const next = new Set(putOff).add(row.id)
        setPutOff(next)
        setChosenId(nextOpenRow(rows, row.id, next)?.id ?? null)
      },
      after: (
        <>
          {rows.length > MANY_QUESTIONS && canUpload && row.entry.kind !== 'contradiction' && (
            <p className="text-muted-foreground mt-5 text-pretty text-sm">{t('handIn.many', { count: total - done })}</p>
          )}
          {more && <div className="mt-6 md:hidden">{more}</div>}
        </>
      ),
    }
    const { entry } = row
    if (entry.kind === 'need') return <NeedQuestion key={row.id} need={entry.need} {...shared} />
    if (entry.kind === 'request') return <RequestQuestion key={row.id} request={entry.request} {...shared} />
    return <ContradictionQuestion key={row.id} item={entry.contradiction} {...shared} />
  }

  return (
    <div className="mx-auto w-full max-w-[1040px]" data-testid="setup-step-questions">
      <div className="max-md:sr-only">
        <StepHeading title={t('heading')}>
          {[
            t('subtitle'),
            named.length > 0
              ? t('perBuilding', { count: named.length })
              : !reading && round.more.length === 0 && view.counts.documentsRead > 0
                ? t('restFound', { count: view.counts.documentsRead })
                : null,
          ]
            .filter(Boolean)
            .join(' ')}
        </StepHeading>
      </div>
      <div className="flex items-start gap-8 md:mt-8">
        {rows.length > 0 && (
          <RoundList rows={rows} buildings={named} currentId={current?.id ?? null} onChoose={setChosenId} note={note} footer={more} />
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {note && <div className={cn('text-muted-foreground text-[13px] leading-snug', rows.length > 0 && 'md:hidden')}>{note}</div>}
          {current?.entry ? (
            ask(current as RoundRow & { entry: RoundEntry })
          ) : (
            <section className="md:bg-card w-full min-w-0 md:rounded-surface md:p-8 md:shadow-xs" data-testid="questions-done">
              <h2 className="text-[22px] font-medium leading-tight md:text-[26px]">
                {total > 0 ? t('doneTitle') : reading ? t('waitingTitle') : t('nothingTitle')}
              </h2>
              <p className="text-muted-foreground mt-3 text-pretty text-[15px] leading-normal">
                {total > 0 ? t('done') : reading ? t('waiting') : t('nothing')}
              </p>
              {more && <div className={cn('mt-6', rows.length > 0 && 'md:hidden')}>{more}</div>}
              <StepFooter
                primary={
                  onNext && (
                    <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={onNext} data-attr="intake-next">
                      {t('next')}
                      <ArrowRight aria-hidden />
                    </Button>
                  )
                }
                progress={total > 0 ? progress : undefined}
              />
            </section>
          )}
        </div>
      </div>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side={isMobile ? 'bottom' : 'right'} closeLabel={t('moreClose')} className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t('more')}</SheetTitle>
            <SheetDescription>{t('moreHint')}</SheetDescription>
          </SheetHeader>
          <InterviewSection needs={round.more} canDecide={canDecide} busy={busy} onDecide={onDecide} bare />
        </SheetContent>
      </Sheet>
    </div>
  )
}
