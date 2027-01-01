'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import { ArrowRight, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { MobileLayoutOnly } from '@/components/ui/layout-only'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useLocale, useTranslations, type Locale } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import type { IntakeView } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { useArrivesOnChange } from '../../hooks/use-arrives-on-change'
import { displayValue } from '../../lib/display'
import { questionRound, type RoundEntry } from '../../lib/question-round'
import { InterviewSection } from '../question-section'
import type { QuestionPosition, RoundFooter } from '../questions/question-shell'
import { HelpfulDocuments } from '../questions/helpful-documents'
import { ContradictionQuestion, NeedQuestion, useContradictionTitle } from '../questions/round-questions'
import { RoundList } from '../questions/round-list'
import { currentRow, nextOpenRow, useRoundMemory, type RoundRow } from '../questions/use-round-memory'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import type { SetupStepProps } from './types'

export { questionRound, type QuestionRound } from '../../lib/question-round'

function placeOf(view: IntakeView, locale: Locale): string | null {
  const register = view.locationRegister
  if (!register?.federalState) return null
  const federalState = displayValue('federal_state', register.federalState, locale)
  const municipality = register.municipality
  // Wien is a municipality and a Bundesland, under one German name.
  const cityState = displayValue('federal_state', register.federalState, 'de')
  return municipality && municipality.localeCompare(cityState, 'de', { sensitivity: 'base' }) !== 0 ? `${municipality}, ${federalState}` : federalState
}

type AskedEntry = Exclude<RoundEntry, { kind: 'documents' }>

export function QuestionsStep({ view, canDecide, busy, canUpload, onDecide, onFiles, onNext }: SetupStepProps): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  const isMobile = useIsMobile()
  const round = questionRound(view)
  const contradictionTitle = useContradictionTitle()
  const labelOf = (entry: RoundEntry): string =>
    entry.kind === 'need' ? entry.need.label : entry.kind === 'documents' ? t('help.row') : contradictionTitle(entry.contradiction)
  const { rows: remembered, markDone } = useRoundMemory(round.entries, labelOf)
  // Files handed in settle a request while its list is open, so the list keeps what it was opened with.
  const rows = remembered.map((row) => (row.group === 'voluntary' && row.entry?.kind === 'documents' ? { ...row, value: String(row.entry.requests.length) } : row))
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [putOff, setPutOff] = useState<ReadonlySet<string>>(() => new Set())
  const [moreOpen, setMoreOpen] = useState(false)
  const current = currentRow(rows, chosenId, putOff)
  const arrives = useArrivesOnChange(current?.id ?? 'done')
  const reading = view.status === 'reading' || (view.status === 'waiting' && view.counts.unreadDocuments > 0)
  const place = placeOf(view, locale)
  const unpublished = view.setupPublished === false
  const readThrough = view.status !== 'failed' && view.counts.documentsRead > 0
  const emptyReason = reading ? 'waiting' : unpublished ? 'unjudged' : readThrough ? 'nothing' : 'nothingOpen'

  const questions = rows.filter((row) => row.group !== 'voluntary')
  const done = questions.filter((row) => row.done).length
  const total = questions.length
  const progress = { done, total, label: t('progress', { done, total }) }
  const allDone = current === null
  const desk: ReactNode = onNext ? (
    <Button type="button" variant={allDone ? 'default' : 'secondary'} className={PRIMARY_ACTION_CLASS} onClick={onNext} data-attr="intake-next">
      {allDone ? t('next') : t('rest')}
      <ArrowRight aria-hidden />
    </Button>
  ) : undefined
  const footer: RoundFooter = { progress, desk }

  const note: ReactNode = unpublished ? (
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

  const whyOf = (entry: AskedEntry): string => {
    if (entry.kind === 'need') return entry.need.decisive ? t('why.decisive') : t('why.register')
    return entry.contradiction.decisive ? t('why.decisive') : t('why.contradiction')
  }

  const ask = (row: RoundRow & { entry: AskedEntry }): JSX.Element => {
    const position: QuestionPosition = {
      index: rows.findIndex((candidate) => candidate.id === row.id) + 1,
      total,
      why: whyOf(row.entry),
    }
    const shared = {
      position,
      footer,
      arrives,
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
          {more}
          {onNext && (
            <Button type="button" variant="link" className={cn(ASIDE_ACTION_CLASS, 'h-auto px-0 font-normal')} onClick={onNext}>
              {t('rest')}
            </Button>
          )}
        </>
      ),
    }
    const { entry } = row
    if (entry.kind === 'need') return <NeedQuestion key={row.id} need={entry.need} {...shared} />
    return <ContradictionQuestion key={row.id} item={entry.contradiction} {...shared} />
  }

  const listed = current?.entry?.kind === 'documents' ? current.entry.requests : null
  if (listed) {
    const openQuestion = questions.find((row) => !row.done)
    return (
      <div className={arrives} data-testid="setup-step-questions">
        <HelpfulDocuments
          requests={listed}
          place={place}
          note={note}
          canDecide={canDecide}
          busy={busy}
          onDecide={onDecide}
          onFiles={canUpload ? onFiles : undefined}
          onNext={onNext}
          onBack={openQuestion && (() => setChosenId(openQuestion.id))}
        />
      </div>
    )
  }

  return (
    <div className="flex w-full gap-8 lg:pr-10" data-testid="setup-step-questions">
      <RoundList rows={rows} currentId={current?.id ?? null} onChoose={setChosenId} note={note} footer={more} />

      {current?.entry ? (
        <div className="flex min-w-0 flex-1 flex-col gap-4 md:max-w-[640px]">
          {note && (
            <MobileLayoutOnly>
              <div className="text-muted-foreground text-[13px] leading-snug">{note}</div>
            </MobileLayoutOnly>
          )}
          {ask(current as RoundRow & { entry: AskedEntry })}
        </div>
      ) : (
        <section
          className="md:bg-card md:border-border w-full min-w-0 md:max-w-[640px] md:self-start md:rounded-[12px] md:border md:px-9 md:py-8"
          data-testid="questions-done"
        >
          <div className={arrives}>
            {note && (
              <MobileLayoutOnly>
                <div className="text-muted-foreground text-[13px] leading-snug">{note}</div>
              </MobileLayoutOnly>
            )}
            <h2 className="text-[22px] leading-[1.3] font-medium">
              {total > 0 ? t('doneTitle') : reading || unpublished ? t('waitingTitle') : t('nothingTitle')}
            </h2>
            <p className="text-muted-foreground mt-2.5 text-[15px] leading-normal md:text-sm">
              {total > 0 ? t('done') : t(emptyReason)}
            </p>
            {more && (
              <MobileLayoutOnly>
                <div className="mt-6">{more}</div>
              </MobileLayoutOnly>
            )}
            <StepFooter primary={desk} progress={total > 0 ? progress : undefined} />
          </div>
        </section>
      )}

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side={isMobile ? 'bottom' : 'right'} closeLabel={t('moreClose')} className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t('more')}</SheetTitle>
            <SheetDescription>{t('moreHint')}</SheetDescription>
          </SheetHeader>
          <InterviewSection needs={round.more} canDecide={canDecide} busy={busy} onDecide={onDecide} />
        </SheetContent>
      </Sheet>
    </div>
  )
}
