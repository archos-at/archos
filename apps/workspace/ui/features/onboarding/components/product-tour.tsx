'use client'

import * as React from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { NextStep, NextStepProvider, useNextStep, type CardComponentProps } from 'nextstepjs'
import { useReducedMotion } from 'motion/react'

import { motionDeliberate, motionInstant } from '@/components/motion'
import { TourCard } from '@/components/ui/tour-card'
import { ShortcutKeys } from '@/components/shell/shortcut-keys'
import { MOD } from '@/components/shell/shortcuts'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import { capturePosthog } from '@/lib/analytics/posthog'
import { patchUserPreferences } from '@/lib/user-preferences/client'
import {
  ARRIVAL_ANCHOR,
  NO_TOURS,
  TOURS,
  TOUR_HOME,
  TOUR_SEEN_KEYS,
  cardShiftY,
  isSetupPage,
  placeStops,
  requestedTour,
  tourAnchorSelector,
  tourForPath,
  withoutTourRequest,
  type AnchorBox,
  type PlacedTourStop,
  type TourEligibility,
  type TourFlags,
  type TourId,
} from '@/lib/onboarding/product-tour'
import type { JSX } from 'react'
import { settleAddress } from '@/shared/utils/settle-address'

const ARRIVAL_TIMEOUT_MS = 5000
const ARRIVAL_POLL_MS = 100
const ARRIVAL_SETTLE_MS = 400
const OPEN_DIALOG = '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"]'
const OPEN_LAYER = `${OPEN_DIALOG}, [role="menu"]`

const StartTourContext = React.createContext<(() => void) | null>(null)
const PlacedStopsContext = React.createContext<readonly PlacedTourStop[]>([])

export interface ProductTourProps extends TourFlags {
  children: React.ReactNode
  eligible?: TourEligibility
  tourAt?: (pathname: string) => TourId | null
}

/** The tour stands beside the page: the library's context is new on every render, which above a page still hydrating would throw its server HTML away. */
export function ProductTour({ children, ...options }: ProductTourProps): JSX.Element {
  const startRef = React.useRef(noop)
  const start = React.useCallback(() => startRef.current(), [])
  return (
    <StartTourContext.Provider value={start}>
      {children}
      <NextStepProvider>
        <ProductTourRunner {...options} startRef={startRef} />
      </NextStepProvider>
    </StartTourContext.Provider>
  )
}

export function useStartProductTour(): () => void {
  return React.useContext(StartTourContext) ?? noop
}

function noop(): void {}

function ProductTourRunner({
  startRef,
  canAccessOfficeShelf,
  canAccessInbox,
  canManageOrganization,
  eligible = NO_TOURS,
  tourAt = tourForPath,
}: Omit<ProductTourProps, 'children'> & { startRef: React.RefObject<() => void> }): JSX.Element {
  const pathname = usePathname() ?? ''
  const router = useRouter()
  const reduceMotion = useReducedMotion()
  const { startNextStep } = useNextStep()
  const forgetPause = usePauseUnderDialogs(tourAt(pathname))
  const phone = useIsMobile()
  const t = useTranslations(onboardingCopy, 'tour')
  const [active, setActive] = React.useState<{ tour: TourId; stops: PlacedTourStop[] } | null>(null)
  const startedRef = React.useRef(new Set<TourId>())
  const pendingReplayRef = React.useRef<TourId | null>(null)
  const here = tourAt(pathname)

  const startHere = React.useCallback(
    (tour: TourId, handover: boolean) => {
      const reader = { canAccessOfficeShelf, canAccessInbox, canManageOrganization, handover, phone }
      const stops = placeStops(TOURS[tour], reader, locateAnchor, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      forgetPause()
      setActive({ tour, stops })
      startNextStep(tour)
      if (!startedRef.current.has(tour)) {
        startedRef.current.add(tour)
        void patchUserPreferences({ [TOUR_SEEN_KEYS[tour]]: new Date().toISOString() })
      }
    },
    [canAccessOfficeShelf, canAccessInbox, canManageOrganization, phone, startNextStep, forgetPause],
  )

  const start = React.useCallback(() => {
    if (here) {
      startHere(here, false)
      return
    }
    pendingReplayRef.current = 'welcome'
    router.push(TOUR_HOME)
  }, [here, router, startHere])
  React.useLayoutEffect(() => {
    startRef.current = start
  }, [start, startRef])

  const search = useSearchParams()?.toString() ?? ''
  const autoStart = here !== null && eligible[here] && !isSetupPage(pathname, search)
  React.useEffect(() => {
    const replay = pendingReplayRef.current
    if (replay && replay === here) {
      pendingReplayRef.current = null
      return waitForArrival(replay, () => startHere(replay, false))
    }
    const requested = requestedTour(window.location.search)
    const handover = requested !== null && requested === here
    if (requested) settleAddress(() => router.replace(withoutTourRequest(pathname, window.location.search), { scroll: false }))
    const tour = handover ? requested : autoStart ? here : null
    if (!tour || (!handover && startedRef.current.has(tour))) return
    return waitForArrival(tour, () => startHere(tour, handover))
  }, [autoStart, here, pathname, router, startHere])

  const tours = React.useMemo(
    () =>
      active
        ? [
            {
              tour: active.tour,
              steps: active.stops.map((stop) => ({
                title: t(`stops.${stop.id}.title`),
                content: (
                  <div key={stop.id} className="animate-arrive motion-reduce:animate-none">
                    <StopBody stop={stop} />
                  </div>
                ),
                selector: stop.side && stop.anchor ? tourAnchorSelector(stop.anchor) : undefined,
                side: stop.side,
                pointerPadding: 12,
                pointerRadius: 12,
              })),
            },
          ]
        : [],
    [active, t],
  )

  const stopCount = active?.stops.length ?? 0

  return (
    <PlacedStopsContext.Provider value={active?.stops ?? EMPTY_STOPS}>
      <NextStep
        steps={tours}
        cardComponent={ProductTourCard}
        displayArrow={false}
        shadowRgb="0, 0, 0"
        shadowOpacity="0.32"
        cardTransition={reduceMotion ? motionInstant : motionDeliberate}
        scrollToTop={false}
        disableConsoleLogs
        onComplete={(tour) => capturePosthog('product_tour_completed', { tour, stops: stopCount })}
        onSkip={(step, tour) =>
          capturePosthog('product_tour_skipped', {
            tour,
            step,
            stop: active?.stops[step]?.id,
            stops: stopCount,
          })
        }
      >
        {null}
      </NextStep>
    </PlacedStopsContext.Provider>
  )
}

function usePauseUnderDialogs(here: TourId | null): () => void {
  const { currentTour, currentStep, isNextStepVisible, startNextStep, setCurrentStep, closeNextStep } = useNextStep()
  const [paused, setPaused] = React.useState<{ tour: string; step: number } | null>(null)

  React.useEffect(() => {
    if (!isNextStepVisible || !currentTour) return
    return pollUntil(
      () => document.querySelector(OPEN_DIALOG) !== null,
      () => {
        setPaused({ tour: currentTour, step: currentStep })
        closeNextStep()
      },
    )
  }, [isNextStepVisible, currentTour, currentStep, closeNextStep])

  React.useEffect(() => {
    if (!paused) return
    return pollUntil(
      () => document.querySelector(OPEN_LAYER) === null,
      () => {
        setPaused(null)
        if (paused.tour !== here) return
        startNextStep(paused.tour)
        setCurrentStep(paused.step)
      },
    )
  }, [paused, here, startNextStep, setCurrentStep])

  return React.useCallback(() => setPaused(null), [])
}

function pollUntil(reached: () => boolean, then: () => void): () => void {
  const timer = window.setInterval(() => {
    if (!reached()) return
    window.clearInterval(timer)
    then()
  }, ARRIVAL_POLL_MS)
  return () => window.clearInterval(timer)
}

function waitForArrival(tour: TourId, start: () => void): () => void {
  const anchors = ARRIVAL_ANCHOR[tour]
  const startedAt = Date.now()
  return pollUntil(() => {
    const elapsed = Date.now() - startedAt
    const ready =
      anchors.length > 0
        ? anchors.some((anchor) => locateAnchor(tourAnchorSelector(anchor)) !== null)
        : elapsed >= ARRIVAL_SETTLE_MS
    return (ready || elapsed >= ARRIVAL_TIMEOUT_MS) && document.querySelector(OPEN_LAYER) === null
  }, start)
}

function locateAnchor(selector: string): AnchorBox | null {
  for (const element of Array.from(document.querySelectorAll(selector))) {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    if (right > left && bottom > top) return { left, right, top, bottom }
  }
  return null
}

const EMPTY_STOPS: readonly PlacedTourStop[] = []

function ProductTourCard({
  step,
  currentStep,
  totalSteps,
  nextStep,
  prevStep,
  skipTour,
}: CardComponentProps): JSX.Element {
  const t = useTranslations(onboardingCopy, 'tour')
  const placed = React.useContext(PlacedStopsContext)[currentStep]
  const middleY = placed?.middleY
  const cardRef = React.useRef<HTMLDivElement>(null)
  const [shiftY, setShiftY] = React.useState(0)
  const [openedAt] = React.useState(currentStep)
  const [moved, setMoved] = React.useState(false)
  if (!moved && currentStep !== openedAt) setMoved(true)
  React.useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight
    setShiftY(middleY === undefined || !height ? 0 : cardShiftY(middleY, height, window.innerHeight))
  }, [middleY, currentStep])
  return (
    <div
      ref={cardRef}
      className={moved ? 'duration-deliberate transition-transform ease-out motion-reduce:transition-none' : undefined}
      style={shiftY ? { transform: `translateY(${shiftY}px)` } : undefined}
    >
    <TourCard
      title={step.title}
      step={currentStep}
      total={totalSteps}
      labels={{
        next: t('next'),
        back: t('back'),
        done: t('done'),
        close: t('close'),
        progress: t('progress', { current: currentStep + 1, total: totalSteps }),
      }}
      onNext={nextStep}
      onBack={prevStep}
      onClose={() => skipTour?.()}
    >
      {step.content}
    </TourCard>
    </div>
  )
}

function StopBody({ stop }: { stop: PlacedTourStop }): JSX.Element {
  const t = useTranslations(onboardingCopy, 'tour')
  if (stop.id === 'search') {
    return (
      <div className="space-y-3">
        <p>{t('stops.search.body')}</p>
        <dl className="space-y-2">
          <TourDetailRow term={t('stops.search.palette')}>
            <ShortcutKeys segments={[{ kind: 'chord', caps: [MOD, 'K'] }]} />
          </TourDetailRow>
          <TourDetailRow term={t('stops.search.cheatsheet')}>
            <ShortcutKeys segments={[{ kind: 'chord', caps: ['?'] }]} />
          </TourDetailRow>
        </dl>
      </div>
    )
  }
  if (stop.id === 'filesOrOfficeShelf' || stop.id === 'filesOrOfficeShelfPhone') {
    return (
      <div className="space-y-3">
        <p>{t(`stops.${stop.id}.body`)}</p>
        <dl className="space-y-2.5">
          <TourDetailRow term={t('stops.filesOrOfficeShelf.filesTerm')} stacked>
            {t('stops.filesOrOfficeShelf.filesDetail')}
          </TourDetailRow>
          <TourDetailRow term={t('stops.filesOrOfficeShelf.officeShelfTerm')} stacked>
            {t('stops.filesOrOfficeShelf.officeShelfDetail')}
          </TourDetailRow>
        </dl>
      </div>
    )
  }
  return <p>{t(`stops.${stop.id}.body`)}</p>
}

function TourDetailRow({
  term,
  stacked = false,
  children,
}: {
  term: string
  stacked?: boolean
  children: React.ReactNode
}): JSX.Element {
  return (
    <div className={stacked ? 'space-y-0.5' : 'flex items-center justify-between gap-3'}>
      <dt className="text-foreground font-medium">{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}
