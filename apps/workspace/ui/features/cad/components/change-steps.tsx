'use client'

import type { JSX } from 'react'
import { Check, EyeOff, Files } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CAD_REACHES, type CadTouched, type CadUnrehearsed } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { decisionOf, reachedBy, type ChangeOnCard } from '../lib/change-decision'
import { withUnitsBeside } from '../lib/values'

const NAMED_STEPS = 3
const TOLD_STEP_BY_STEP = 6

export function StepNotes({ notes }: { notes: readonly string[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const named = notes.length === NAMED_STEPS + 1 ? notes : notes.slice(0, NAMED_STEPS)
  const more = notes.length - named.length
  if (notes.length === 0) return null
  return (
    <ul className="flex flex-col gap-0.5 pl-5 text-sm">
      {named.map((note) => (
        <li key={note} className="text-pretty [overflow-wrap:anywhere]">
          {withUnitsBeside(note)}
        </li>
      ))}
      {more > 0 && <li className="text-muted-foreground">{t('change.moreSteps', { count: more })}</li>}
    </ul>
  )
}

/** What a person could not see tried out, and what it reaches. */
export function UnrehearsedSteps({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { rehearsed, unrehearsed } = decisionOf(change)
  const steps = stepsOf(unrehearsed)
  if (isToldStepByStep(steps))
    return (
      <div className="flex flex-col gap-2.5">
        <StepList steps={steps} />
        {!rehearsed && <FactLine icon={EyeOff}>{t('change.notRehearsedAbove')}</FactLine>}
      </div>
    )
  const notes = notesOf(steps)
  return (
    <>
      {!rehearsed && (
        <div className="flex flex-col gap-1" data-testid="cad-unrehearsed">
          <FactLine icon={EyeOff}>{t(notes.length > 0 ? 'change.notRehearsedSteps' : 'change.notRehearsed')}</FactLine>
          <StepNotes notes={notes} />
        </div>
      )}
      <EveryPlaceReached steps={steps} />
    </>
  )
}

/** The same steps while and after they run. What was not carried out is told above. */
export function StepsThatRan({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const missed = change.outcome?.missed ?? []
  if (missed.some(({ note }) => !note)) return null
  const notDone = new Set(missed.map(({ note }) => note))
  const steps = stepsOf(decisionOf(change).unrehearsed).filter(({ note, touches }) => (note ? !notDone.has(note) : touches.length > 0))
  const ran = change.status === 'applied'
  if (steps.length === 0) return null
  if (steps.length <= TOLD_STEP_BY_STEP) return <StepList steps={steps} ran={ran} />
  return (
    <div className="flex flex-col gap-1.5" data-testid="cad-steps">
      <StepNotes notes={notesOf(steps)} />
      <EveryPlaceReached steps={steps} ran={ran} />
    </div>
  )
}

const notesOf = (steps: readonly Step[]): string[] => steps.flatMap(({ note }) => note ?? [])

const isToldStepByStep = (steps: readonly Step[]): boolean =>
  steps.length <= TOLD_STEP_BY_STEP && steps.some(({ touches }) => touches.length > 0)

interface Step {
  note: string | null
  touches: CadTouched[]
}

function stepsOf(unrehearsed: readonly CadUnrehearsed[]): Step[] {
  const steps = new Map<string, Step>()
  for (const { step, note, touches = [] } of unrehearsed) {
    const key = note ?? `step ${step}`
    const there = steps.get(key)?.touches ?? []
    const added = touches.filter(({ does, what }) => !there.some((one) => one.does === does && one.what === what))
    steps.set(key, { note, touches: [...there, ...added] })
  }
  return [...steps.values()]
}

function StepList({ steps, ran = false }: { steps: readonly Step[]; ran?: boolean }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <ul className="flex flex-col gap-2.5 text-sm" data-card-part="steps" data-testid="cad-steps">
      {steps.map(({ note, touches }, index) => (
        <li key={index} className="flex min-w-0 flex-col gap-0.5">
          {note && (
            <span className="flex min-w-0 items-start gap-1.5">
              {ran && <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />}
              <span className="min-w-0 text-pretty [overflow-wrap:anywhere]">{withUnitsBeside(note)}</span>
            </span>
          )}
          {touches.map(({ does, what }) => (
            <span key={`${does} ${what}`} className="text-muted-foreground text-xs leading-snug">
              {t(`change.${ran ? 'touched' : 'touches'}.${does}`)}
              <Place className="text-foreground block">{what}</Place>
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
}

function EveryPlaceReached({ steps, ran = false }: { steps: readonly Step[]; ran?: boolean }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const reached = reachedBy({ unrehearsed: steps })
  if (reached.size === 0) return null
  return (
    <div className="flex flex-col gap-1.5" data-testid="cad-reached">
      {CAD_REACHES.filter((does) => reached.has(does)).map((does) => (
        <div key={does} className="flex flex-col gap-0.5">
          <FactLine icon={Files}>{t(`change.${ran ? 'touched' : 'touches'}.${does}`)}</FactLine>
          <ul className="flex flex-col gap-0.5 pl-5 text-sm">
            {reached.get(does)?.map((what) => (
              <li key={what}>
                <Place>{what}</Place>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** A path breaks after a folder, and inside a name only where the name is wider than the card. */
function Place({ children, className }: { children: string; className?: string }): JSX.Element {
  return (
    <bdi className={cn('[overflow-wrap:anywhere]', className)}>
      {children.split(/(?<=[^\\/][\\/])(?![\\/])/).map((part, index) => (
        <span key={index} className="inline-block max-w-full whitespace-pre-wrap">
          {part}
        </span>
      ))}
    </bdi>
  )
}
