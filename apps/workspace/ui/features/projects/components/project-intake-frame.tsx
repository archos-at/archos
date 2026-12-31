'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check } from 'lucide-react'

import { scrollTravel } from '@/components/motion'
import { Arrival } from '@/components/motion/height-arrival'
import { onceStill } from '@/components/motion/once-still'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { cn } from '@/lib/utils'

/** At least as tall as the scroll area it stands in, so `IntakeBar` ends at the bottom of it however short the step is. */
interface IntakeFrameProps {
  notice?: ReactNode
  rail: ReactNode
  children: ReactNode
  waiting?: boolean
  afterPlaceholder?: boolean
}

export function IntakeFrame({ notice, rail, children, waiting = false, afterPlaceholder = false }: IntakeFrameProps) {
  return (
    <div {...(waiting && { 'aria-busy': true, 'data-testid': 'intake-skeleton' })} data-after-placeholder={afterPlaceholder || undefined} className="listing-container flex min-h-full shrink-0 flex-col px-4 pt-6 md:px-8">
      {notice}
      <div className="flex flex-1 flex-col lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-10">
        {rail}
        <div className="flex min-w-0 flex-1 flex-col lg:max-w-2xl lg:self-stretch">{children}</div>
      </div>
    </div>
  )
}

/** The step a press brings stands at its beginning in the frame it arrives in, and takes over the focus the old one held. */
export function useStepBeginning(step: number | null) {
  const beginning = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = step
    if (before === null || step === null || before === step) return
    beginning.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [step])
  return { beginning, heading }
}

export function useFirstUnanswered() {
  const form = useRef<HTMLFormElement>(null)
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    const question = refusals > 0 ? form.current?.querySelector('[data-unanswered]') : null
    if (!question) return
    question.querySelector<HTMLElement>('input, textarea, [role=combobox], [role=group] button')?.focus({ preventScroll: true })
    return onceStill(question, () => question.scrollIntoView({ block: 'center', behavior: scrollTravel() }))
  }, [refusals])
  return { form, goToUnanswered: () => setRefusals((count) => count + 1) }
}

export interface IntakeBarProps {
  step: number
  total: number
  isReview: boolean
  isEdit: boolean
  checksBeforeSaving: boolean
  checking?: boolean
  saving?: boolean
  saved?: boolean
  held?: boolean
  notice?: ReactNode
  advanceRef?: RefObject<HTMLButtonElement | null>
  onBack?: () => void
}

export function IntakeBar({ step, total, saving = false, notice, onBack, ...advance }: IntakeBarProps) {
  const t = useTranslations(projectsCopy)
  const first = step === 0
  return (
    <div
      data-testid="intake-bar"
      className="bg-background/85 sticky bottom-0 z-20 -mx-4 mt-10 border-t px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:pt-4 [@media(max-height:31rem)]:pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(max-height:31rem)]:pt-2"
    >
      <Arrival>{notice}</Arrival>
      <div className="flex items-center justify-between gap-3 sm:gap-4">
        <Button
          type="button"
          variant="secondary"
          data-attr="intake-back"
          disabled={saving}
          aria-disabled={first || undefined}
          onClick={first ? undefined : onBack}
          className="aria-disabled:cursor-default aria-disabled:opacity-50"
        >
          {t('intake.back')}
        </Button>
        <span className="text-muted-foreground hidden text-xs tabular-nums sm:inline">
          {total > 0 && t('intake.stepCounter', { current: step + 1, total })}
        </span>
        <AdvanceButton saving={saving} {...advance} />
      </div>
    </div>
  )
}

type AdvanceFace = 'next' | 'save' | 'checking' | 'saving' | 'saved'

const HELD = 'aria-disabled:bg-foreground/[0.07] aria-disabled:text-foreground/35 aria-disabled:shadow-none'

/** One button for the whole walk: every word it will ever say keeps its room, so it never changes its box. */
function AdvanceButton({
  isReview,
  isEdit,
  checksBeforeSaving,
  checking = false,
  saving = false,
  saved = false,
  held = false,
  advanceRef,
}: Omit<IntakeBarProps, 'step' | 'total' | 'notice' | 'onBack'>) {
  const t = useTranslations(projectsCopy)
  const working = (checking || saving) && !saved
  const showsWork = useDelayedFlag(working && !held)
  const words: Partial<Record<AdvanceFace, string>> = {
    next: t('intake.next'),
    save: isEdit ? t('intake.saveChanges') : t('intake.saveAndSee'),
    ...(checksBeforeSaving && { checking: t('intake.consistency.checking') }),
    saving: t('intake.saving'),
    saved: t('intake.saved'),
  }
  const press = isReview ? { attr: 'intake-save', word: 'save' as const } : { attr: 'intake-next', word: 'next' as const }
  const work = checking ? 'checking' : 'saving'
  const face: AdvanceFace = saved ? 'saved' : showsWork ? work : press.word
  return (
    <>
      <Button
        ref={advanceRef}
        type="submit"
        data-attr={press.attr}
        aria-disabled={working || saved || held || undefined}
        aria-busy={working || undefined}
        onKeyDown={(event) => {
          if (event.repeat && event.key === 'Enter') event.preventDefault()
        }}
        className={cn(
          'aria-disabled:cursor-default max-sm:min-w-0 max-sm:flex-1 max-sm:whitespace-normal max-sm:px-3 max-sm:py-0 max-sm:leading-tight',
          held && !saved && HELD
        )}
      >
        <span className="grid">
          {Object.entries(words).map(([name, word]) => (
            <span
              key={name}
              aria-hidden={name !== face || undefined}
              className={cn(
                'duration-quick col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity ease-out motion-reduce:transition-none',
                name !== face && 'opacity-0'
              )}
            >
              {(name === 'checking' || name === 'saving') && (
                <span className="size-4 shrink-0">{name === face && <Spinner size="sm" aria-hidden="true" />}</span>
              )}
              {name === 'saved' && <Check aria-hidden />}
              {word}
            </span>
          ))}
        </span>
      </Button>
      <span className="sr-only" role="status">
        {face === press.word ? '' : words[face]}
      </span>
    </>
  )
}

export function IntakeSkeleton({ afterPlaceholder, ...bar }: Pick<IntakeBarProps, 'isEdit' | 'checksBeforeSaving'> & Pick<IntakeFrameProps, 'afterPlaceholder'>) {
  return (
    <IntakeFrame
      waiting
      afterPlaceholder={afterPlaceholder}
      rail={
        <div className="hidden space-y-3 lg:block">
          <Skeleton className="h-3 w-20" />
          {Array.from({ length: 8 }, (_, row) => (
            <Skeleton key={row} className="h-9 w-full" />
          ))}
        </div>
      }
    >
      <div className="flex-1">
        <Skeleton className="mb-3 h-11 w-full lg:hidden" />
        <Skeleton className="mt-3 h-2 w-full" />
        <Skeleton className="mt-8 h-6 w-56" />
        <div className="mt-6 space-y-6">
          {[0, 1, 2].map((question) => (
            <div key={question} className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="contents" inert aria-hidden="true">
        <IntakeBar step={0} total={0} isReview={false} held {...bar} />
      </div>
    </IntakeFrame>
  )
}
