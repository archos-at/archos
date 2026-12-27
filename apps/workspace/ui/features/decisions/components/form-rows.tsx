'use client'

import { useId, useState, type JSX, type ReactNode } from 'react'
import type { IssuePeople } from '@/components/project-issue/issue-fields'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { FieldError } from '@/components/ui/field'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { localCalendarDay } from '@/lib/format'
import type { DecisionView } from '@/lib/project-decisions/view'
import { MAX_DECIDER_NAME, MAX_DECISION_PART, MAX_DECISION_STATEMENT, MAX_DECISION_FOLDER } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { UNSAID, type Decider } from '../lib/decider'
import { isFolderChoice } from '../lib/folders'

const NONE = 'none'
const OTHER = 'other'
const BARE = 'border-transparent bg-transparent shadow-none hover:border-transparent focus-visible:border-transparent'

/** The decision itself, written large: the one thing a person came to put down. */
export function SentenceField({ label, value, onChange, onSubmit, maxLength = MAX_DECISION_STATEMENT, testId = 'decision-statement', autoFocus = false }: { label: string; value: string; onChange: (value: string) => void; onSubmit?: () => void; maxLength?: number; testId?: string; autoFocus?: boolean }): JSX.Element {
  return (
    <Textarea
      rows={1}
      autoFocus={autoFocus}
      value={value}
      maxLength={maxLength}
      aria-label={label}
      placeholder={label}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
        event.preventDefault()
        onSubmit?.()
      }}
      className={cn(BARE, 'max-h-56 min-h-9 resize-none overflow-y-auto p-0 text-2xl leading-8 font-medium pointer-coarse:text-2xl')}
      data-testid={testId}
    />
  )
}

export function FormRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-t">
      <label htmlFor={htmlFor} className="text-muted-foreground shrink-0 text-sm pointer-coarse:text-base">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 justify-end">{children}</div>
    </div>
  )
}

function RowSelect({ id, value, onChange, children, testId }: { id: string; value: string; onChange: (value: string) => void; children: ReactNode; testId: string }): JSX.Element {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className={cn(BARE, FOCUS_RING_INSET, '-mr-2 max-w-full min-w-0 px-2')} data-testid={testId} data-attr={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">{children}</SelectContent>
    </Select>
  )
}

const ROW_INPUT = cn(BARE, 'h-10 px-0 text-right')

const outsideOption = (name: string): string => `name:${name}`
const memberOption = (userId: string): string => `member:${userId}`

export function DeciderRow({
  people: { people },
  names,
  value,
  onChange,
  unsaidLabel,
  mayStayOpen = false,
}: {
  people: IssuePeople
  /** People without an account whom this log knows already. */
  names: readonly string[]
  value: Decider
  onChange: (decider: Decider) => void
  /** What the first choice says, where leaving it keeps somebody already named. */
  unsaidLabel?: string
  mayStayOpen?: boolean
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const id = useId()
  const [typing, setTyping] = useState(false)
  const option = (): string => {
    if (value.kind === 'member') return memberOption(value.userId)
    if (value.kind === 'open') return 'open'
    if (value.kind === 'unsaid') return NONE
    return typing ? OTHER : outsideOption(value.name)
  }
  const choose = (next: string): void => {
    setTyping(next === OTHER)
    if (next === NONE) return onChange(UNSAID)
    if (next === 'open') return onChange({ kind: 'open' })
    if (next === OTHER) return onChange({ kind: 'outside', name: '' })
    const known = names.find((name) => outsideOption(name) === next)
    if (known !== undefined) return onChange({ kind: 'outside', name: known })
    const person = people.find(({ userId }) => memberOption(userId) === next)
    if (person) onChange({ kind: 'member', userId: person.userId, name: person.name, you: person.you })
  }
  return (
    <>
      <FormRow label={t('fields.decider')} htmlFor={id}>
        <RowSelect id={id} value={option()} onChange={choose} testId="decision-decider">
          <SelectItem value={NONE}>{unsaidLabel ?? t('fields.unsaid')}</SelectItem>
          {[...people]
            .sort((a, b) => Number(b.you) - Number(a.you))
            .map((person) => (
              <SelectItem key={person.userId} value={memberOption(person.userId)}>
                {person.you ? t('fields.me') : person.name}
              </SelectItem>
            ))}
          {names.map((name) => (
            <SelectItem key={name} value={outsideOption(name)}>
              {name}
            </SelectItem>
          ))}
          <SelectItem value={OTHER}>{t('fields.outside')}</SelectItem>
          {mayStayOpen && <SelectItem value="open">{t('fields.nobodyYet')}</SelectItem>}
        </RowSelect>
      </FormRow>
      {typing && value.kind === 'outside' && (
        <FormRow label={t('fields.outsideName')} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            autoFocus
            value={value.name}
            maxLength={MAX_DECIDER_NAME}
            placeholder={t('fields.outsidePlaceholder')}
            onChange={(event) => onChange({ kind: 'outside', name: event.target.value })}
            className={ROW_INPUT}
            data-testid="decision-decider-name"
          />
        </FormRow>
      )}
    </>
  )
}

interface NameRowWords {
  label: string
  none: string
  another: string
  anotherName: string
}

function NameRow({ names, value, onChange, words, maxLength, testId }: { names: readonly string[]; value: string | null; onChange: (name: string | null) => void; words: NameRowWords; maxLength: number; testId: string }): JSX.Element {
  const id = useId()
  const [typing, setTyping] = useState(false)
  const listed = value !== null && !typing && !names.includes(value) ? [value, ...names] : names
  const choose = (next: string): void => {
    setTyping(next === OTHER)
    onChange(next === NONE || next === OTHER ? null : next.slice('name:'.length))
  }
  return (
    <>
      <FormRow label={words.label} htmlFor={id}>
        <RowSelect id={id} value={typing ? OTHER : value === null ? NONE : outsideOption(value)} onChange={choose} testId={testId}>
          <SelectItem value={NONE}>{words.none}</SelectItem>
          {listed.map((name) => (
            <SelectItem key={name} value={outsideOption(name)}>
              {name}
            </SelectItem>
          ))}
          <SelectItem value={OTHER}>{words.another}</SelectItem>
        </RowSelect>
      </FormRow>
      {typing && (
        <FormRow label={words.anotherName} htmlFor={`${id}-name`}>
          <Input id={`${id}-name`} autoFocus value={value ?? ''} maxLength={maxLength} onChange={(event) => onChange(event.target.value.trimStart() || null)} className={ROW_INPUT} data-testid={`${testId}-name`} />
        </FormRow>
      )}
    </>
  )
}

interface OneNameRowProps {
  names: readonly string[]
  value: string | null
  onChange: (name: string | null) => void
}

export function FolderChoiceRow({ suggested = null, ...props }: OneNameRowProps & { suggested?: string | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  return (
    <>
      <NameRow {...props} words={{ label: t('fields.folder'), none: t('fields.noFolder'), another: t('fields.newFolder'), anotherName: t('fields.newFolderName') }} maxLength={MAX_DECISION_FOLDER} testId="decision-folder-choice" />
      <Arrival>
        {suggested !== null && (
          <div className="flex justify-end pb-2">
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -mr-3 max-w-full" onClick={() => props.onChange(suggested)} data-attr="decision-folder-suggested" data-testid="decision-folder-suggested">
              <span className="truncate">{t('fields.suggestedFolder', { folder: suggested })}</span>
            </Button>
          </div>
        )}
      </Arrival>
      <Arrival>{!isFolderChoice(props.value) && <FieldError className="pb-3 text-right">{t('folders.badName')}</FieldError>}</Arrival>
    </>
  )
}

export function PartRow(props: OneNameRowProps): JSX.Element {
  const t = useTranslations(decisionsCopy)
  return <NameRow {...props} words={{ label: t('fields.part'), none: t('fields.noPart'), another: t('fields.newPart'), anotherName: t('fields.newPartName') }} maxLength={MAX_DECISION_PART} testId="decision-part" />
}

export function ChangesRow({ label, none, candidates, value, onChange }: { label: string; none: string; candidates: readonly Pick<DecisionView, 'id' | 'statement'>[]; value: string | null; onChange: (decisionId: string | null) => void }): JSX.Element | null {
  const id = useId()
  if (candidates.length === 0) return null
  return (
    <FormRow label={label} htmlFor={id}>
      <RowSelect id={id} value={value ?? NONE} onChange={(next) => onChange(next === NONE ? null : next)} testId="decision-changes">
        <SelectItem value={NONE}>{none}</SelectItem>
        {candidates.map((one) => (
          <SelectItem key={one.id} value={one.id}>
            {one.statement}
          </SelectItem>
        ))}
      </RowSelect>
    </FormRow>
  )
}

export function DecidedOnRow({ value, onChange }: { value: string | null; onChange: (day: string | null) => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const id = useId()
  return (
    <FormRow label={t('fields.decidedOn')} htmlFor={id}>
      <div className="w-36">
        <DateInput id={id} value={value ?? ''} max={localCalendarDay()} onChange={(day) => onChange(day || null)} className={ROW_INPUT} data-testid="decision-decided-on" />
      </div>
    </FormRow>
  )
}

export function TextRow({ label, value, onChange, maxLength, testId }: { label: string; value: string; onChange: (value: string) => void; maxLength: number; testId: string }): JSX.Element {
  const id = useId()
  return (
    <div className="flex flex-col gap-1 border-t py-3">
      <label htmlFor={id} className="text-muted-foreground text-sm pointer-coarse:text-base">
        {label}
      </label>
      <Textarea id={id} rows={1} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} className={cn(BARE, 'min-h-6 resize-none p-0')} data-testid={testId} />
    </div>
  )
}
