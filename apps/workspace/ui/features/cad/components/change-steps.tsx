'use client'

import type { JSX } from 'react'
import { EyeOff, Files } from 'lucide-react'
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

/** What a person could not see tried out: each step with the files it reaches, or all files by kind where the steps are many. */
export function UnrehearsedSteps({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { rehearsed, unrehearsed } = decisionOf(change)
  const steps = stepsOf(unrehearsed)
  const reachesAnything = steps.some(({ touches }) => touches.length > 0)
  if (reachesAnything && steps.length <= TOLD_STEP_BY_STEP)
    return (
      <div className="flex flex-col gap-2.5">
        <StepList steps={steps} />
        {!rehearsed && <FactLine icon={EyeOff}>{t('change.notRehearsedAbove')}</FactLine>}
      </div>
    )
  const notes = steps.flatMap(({ note }) => note ?? [])
  return (
    <>
      {!rehearsed && (
        <div className="flex flex-col gap-1" data-testid="cad-unrehearsed">
          <FactLine icon={EyeOff}>{t(notes.length > 0 ? 'change.notRehearsedSteps' : 'change.notRehearsed')}</FactLine>
          <StepNotes notes={notes} />
        </div>
      )}
      {reachesAnything && <EveryPlaceReached change={change} />}
    </>
  )
}

/** The same steps while and after they run. What was not carried out is told above. */
export function StepsThatRan({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const missed = new Set(change.outcome?.missed?.flatMap(({ note }) => note ?? []))
  const steps = stepsOf(decisionOf(change).unrehearsed).filter(({ note, touches }) => touches.length > 0 && !(note && missed.has(note)))
  const isUnsure = change.outcome?.missed?.some(({ note }) => !note) ?? false
  return steps.length === 0 || isUnsure || steps.length > TOLD_STEP_BY_STEP ? null : <StepList steps={steps} ran={change.status === 'applied'} />
}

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
    <ul className="flex flex-col gap-2.5 text-sm" data-testid="cad-steps">
      {steps.map(({ note, touches }, index) => (
        <li key={index} className="flex min-w-0 flex-col gap-0.5">
          {note && <span className="text-pretty [overflow-wrap:anywhere]">{withUnitsBeside(note)}</span>}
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

function EveryPlaceReached({ change }: { change: ChangeOnCard }): JSX.Element {
  const t = useTranslations(cadCopy)
  const reached = reachedBy(change)
  return (
    <div className="flex flex-col gap-1.5" data-testid="cad-reached">
      {CAD_REACHES.filter((does) => reached.has(does)).map((does) => (
        <div key={does} className="flex flex-col gap-0.5">
          <FactLine icon={Files}>{t(`change.touches.${does}`)}</FactLine>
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
