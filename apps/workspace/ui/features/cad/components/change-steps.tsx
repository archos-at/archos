'use client'

import type { JSX } from 'react'
import { Check, EyeOff, Files, Pin } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CAD_REACHES, type CadTouched, type CadUnrehearsed } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { isSettingOfAThing } from '@/lib/cad/change-selection'
import { decisionOf, reachedBy, type ChangeOnCard } from '../lib/change-decision'
import { saidByStep } from '../lib/change-table'
import { fieldWordOf } from '../lib/field-names'
import { keptTogether } from '../lib/values'
import { OpenFolder } from './open-folder'

const NAMED_STEPS = 3
const TOLD_STEP_BY_STEP = 6

const NOTHING: ReadonlySet<string> = new Set()
const namedOf = (notes: readonly string[]): readonly string[] => (notes.length === NAMED_STEPS + 1 ? notes : notes.slice(0, NAMED_STEPS))

const staysOf = (change: ChangeOnCard): ReadonlySet<string> => {
  const { takeBack, stays } = decisionOf(change)
  return takeBack === 'partly' ? new Set(stays) : NOTHING
}

export function namedNotes(change: ChangeOnCard): readonly string[] {
  const { rehearsed, unrehearsed } = decisionOf(change)
  if (isToldByValues(change)) return []
  const steps = stepsOf(unrehearsed)
  const tried = triedNotes(change)
  if (isToldStepByStep(steps)) return [...namedOf(tried), ...notesOf(steps)]
  return [...namedOf(tried), ...(rehearsed ? [] : namedOf(notesOf(steps)))]
}

const KNOWN_FIELDS = new Set(Object.keys(cadCopy.messages.en.fields))
const hasAWord = (field: string | null): boolean => field !== null && fieldWordOf(field, KNOWN_FIELDS) !== 'other'

const isToldByValues = ({ changes }: ChangeOnCard): boolean => changes.length > 0 && changes.every((row) => isSettingOfAThing(row) && hasAWord(row.field))

function triedNotes(change: ChangeOnCard): string[] {
  const untried = new Set(change.unrehearsed.map(({ note }) => note))
  return saidByStep(change.changes).filter((note) => !untried.has(note))
}

export function TriedSteps({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const notes = triedNotes(change)
  return notes.length > 0 ? (
    <div data-testid="cad-tried-steps">
      <StepNotes notes={notes} staying={staysOf(change)} />
    </div>
  ) : null
}

function StaysNote(): JSX.Element {
  const t = useTranslations(cadCopy)
  return <FactLine icon={Pin} testId="cad-step-stays">{t('change.staysStep')}</FactLine>
}

export function StepNotes({ notes, staying = NOTHING }: { notes: readonly string[]; staying?: ReadonlySet<string> }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const named = namedOf(notes)
  const more = notes.length - named.length
  if (notes.length === 0) return null
  return (
    <ul className="flex flex-col gap-0.5 pl-5 text-sm">
      {named.map((note) => (
        <li key={note} className="text-pretty [overflow-wrap:anywhere]">
          {keptTogether(note)}
          {staying.has(note) && <StaysNote />}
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
  if (change.changes.length === 0) return null
  if (isToldStepByStep(steps))
    return (
      <div className="flex flex-col gap-2.5">
        <StepList steps={steps} staying={staysOf(change)} />
        {!rehearsed && <FactLine icon={EyeOff}>{t('change.notRehearsedAbove')}</FactLine>}
      </div>
    )
  const isTold = isToldByValues(change)
  const notes = notesOf(steps)
  return (
    <>
      {!rehearsed && isTold && <FactLine icon={EyeOff} testId="cad-unrehearsed">{t('change.notRehearsedAbove')}</FactLine>}
      {!rehearsed && !isTold && (
        <div className="flex flex-col gap-1" data-testid="cad-unrehearsed">
          <FactLine icon={EyeOff}>{t(notes.length > 0 ? 'change.notRehearsedSteps' : 'change.notRehearsed')}</FactLine>
          <StepNotes notes={notes} staying={staysOf(change)} />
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
  const steps = [...triedNotes(change).map((note) => ({ note, touches: [] })), ...stepsOf(decisionOf(change).unrehearsed)].filter(({ note, touches }) => (note ? !notDone.has(note) : touches.length > 0))
  const ran = change.status === 'applied'
  if (steps.length === 0 || change.changes.length === 0) return null
  if (steps.length <= TOLD_STEP_BY_STEP) return <StepList steps={steps} ran={ran} wroteBy={ran ? change : undefined} />
  return (
    <div className="flex flex-col gap-1.5" data-testid="cad-steps">
      <StepNotes notes={notesOf(steps)} />
      <EveryPlaceReached steps={steps} ran={ran} wroteBy={ran ? change : undefined} />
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

const WROTE: ReadonlySet<CadTouched['does']> = new Set(['writes', 'replaces'])

function StepList({ steps, ran = false, wroteBy, staying = NOTHING }: { steps: readonly Step[]; ran?: boolean; wroteBy?: ChangeOnCard; staying?: ReadonlySet<string> }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <ul className="flex flex-col gap-2.5 text-sm" data-card-part="steps" data-testid="cad-steps">
      {steps.map(({ note, touches }, index) => (
        <li key={index} className="flex min-w-0 flex-col gap-0.5">
          {note && (
            <span className="flex min-w-0 items-start gap-1.5">
              {ran && <Check className="text-success mt-0.5 size-4 shrink-0" aria-hidden />}
              <span className="min-w-0 text-pretty [overflow-wrap:anywhere]">{keptTogether(note)}</span>
            </span>
          )}
          {touches.map(({ does, what }) => (
            <span key={`${does} ${what}`} className="text-muted-foreground text-xs leading-snug">
              {t(`change.${ran ? 'touched' : 'touches'}.${does}`)}
              <Place className="text-foreground block">{what}</Place>
              {wroteBy && WROTE.has(does) && <OpenFolder change={wroteBy} path={what} />}
            </span>
          ))}
          {note && staying.has(note) && <StaysNote />}
        </li>
      ))}
    </ul>
  )
}

function EveryPlaceReached({ steps, ran = false, wroteBy }: { steps: readonly Step[]; ran?: boolean; wroteBy?: ChangeOnCard }): JSX.Element | null {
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
                {wroteBy && WROTE.has(does) && <OpenFolder change={wroteBy} path={what} />}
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
