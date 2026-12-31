'use client'

import { useEffect, useId, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { PresentRows } from '@/components/motion/presence-list'
import { Arrival } from '@/components/motion/height-arrival'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { DateInput, everyFieldReads } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'
import { REVIEW_ROLES, type ReviewRole } from '@/lib/drawing-reviews/roles'
import type { ReviewPersonInput, ReviewView } from '@/lib/drawing-reviews/wire'
import { localCalendarDay } from '@/lib/format'
import type { FileAssignee } from '../../file-types'
import { useDocumentAssignees } from '../../hooks/use-document-assignees'
import type { ReviewRound } from '../../hooks/use-review-round'
import { matchesEveryWord } from '@/shared/utils/every-word'

export interface RoundPerson {
  personId: string
  name: string
  role: ReviewRole
  label: string | null
  external: boolean
}

const fromRound = (review: ReviewView | null): RoundPerson[] =>
  (review?.people ?? []).map(({ personId, name, role, label, external }) => ({ personId, name, role, label, external }))

const choiceOf = (people: readonly RoundPerson[], dueOn: string, note: string): string =>
  JSON.stringify([people.map(({ personId, role }) => [personId, role]), dueOn, note.trim()])

/** Who is in the round, what each does, until when, and a note to everyone (v9). The same dialog edits an open round. */
export function StartReviewDialog({
  open,
  onOpenChange,
  documentId,
  subtitle,
  round,
  me,
  invite = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  documentId: string
  /** "Level 2 floor plan · Revision 3" */
  subtitle: string
  round: Pick<ReviewRound, 'review' | 'start' | 'change' | 'close'>
  me: { userId: string; name: string } | null
  /** Inviting someone outside the office by link: adds them as a person of the round. */
  invite?: ((add: (person: RoundPerson) => void) => ReactNode) | null
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const editing = round.review !== null && round.review.closedAt === null
  const [assignees] = useDocumentAssignees(documentId, open)
  const [people, setPeople] = useState<RoundPerson[]>([])
  const [query, setQuery] = useState('')
  const dueId = useId()
  const due = useRef<HTMLDivElement>(null)
  const [dueOn, setDueOn] = useState('')
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')

  const filledFor = useRef<boolean | null>(null)
  const filledWith = useRef('')
  useEffect(() => {
    if (!open) {
      filledFor.current = null
      return
    }
    if (filledFor.current === editing) return
    filledFor.current = editing
    const current = editing ? fromRound(round.review) : []
    const withMe = me && !current.some((person) => person.personId === me.userId)
      ? [{ personId: me.userId, name: me.name, role: 'reviews' as const, label: null, external: false }, ...current]
      : current
    const givenDueOn = editing ? (round.review?.dueOn ?? '') : ''
    const givenNote = editing ? (round.review?.note ?? '') : ''
    filledWith.current = choiceOf(withMe, givenDueOn, givenNote)
    setPeople(withMe)
    setDueOn(givenDueOn)
    setNote(givenNote)
    setQuery('')
    setState('idle')
  }, [open, editing, round.review, me])

  const matches = useMemo(() => {
    if (query.trim() === '') return []
    const taken = new Set(people.map((person) => person.personId))
    return assignees
      .filter((candidate: FileAssignee) => !taken.has(candidate.userId))
      .filter((candidate) => matchesEveryWord([candidate.name, candidate.email], query))
      .slice(0, 6)
  }, [assignees, people, query])

  const add = (person: RoundPerson) => {
    setPeople((current) => (current.some((entry) => entry.personId === person.personId) ? current : [...current, person]))
    setQuery('')
  }
  const setRole = (personId: string, role: ReviewRole) =>
    setPeople((current) => current.map((person) => (person.personId === personId ? { ...person, role } : person)))
  const remove = (personId: string) => setPeople((current) => current.filter((person) => person.personId !== personId))

  const submit = async () => {
    if (!everyFieldReads(due.current)) return
    setState('sending')
    const input: ReviewPersonInput[] = people.map(({ personId, role, label }) => ({ personId, role, label }))
    try {
      if (editing) await round.change({ people: input, dueOn: dueOn || null, note: note.trim() || null })
      else await round.start({ people: input, dueOn: dueOn || null, note: note.trim() || null })
      onOpenChange(false)
    } catch {
      setState('failed')
    }
  }
  const closeRound = async () => {
    setState('sending')
    try {
      await round.close()
      onOpenChange(false)
    } catch {
      setState('failed')
    }
  }

  const guard = useUnsavedEditGuard({ dirty: () => state !== 'sending' && choiceOf(people, dueOn, note) !== filledWith.current, onOpenChange })
  useBackCloses(open, () => guard.onOpenChange(false))
  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent className="max-w-xl" data-testid="start-review-dialog">
          <DialogHeader>
            <DialogTitle>{editing ? t('review.start.editTitle') : t('review.start.title')}</DialogTitle>
            <DialogDescription>{subtitle}</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" aria-hidden />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('review.start.search')}
              aria-label={t('review.start.search')}
              className="pl-8"
              data-testid="start-review-search"
            />
            {matches.length > 0 && (
              <ul className="bg-popover absolute inset-x-0 top-full z-10 mt-1 rounded-surface border p-1 shadow-floating" role="listbox">
                {matches.map((candidate) => (
                  <li key={candidate.userId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      className="hover:bg-hover flex min-h-10 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm pointer-coarse:min-h-11"
                      onClick={() =>
                        add({ personId: candidate.userId, name: candidate.name ?? candidate.email ?? candidate.userId, role: 'reviews', label: null, external: false })
                      }
                      data-attr="start-review-add"
                    >
                      <PersonAvatar person={{ userId: candidate.userId, name: candidate.name ?? candidate.email ?? '' }} size="sm" />
                      <span className="min-w-0 flex-1 truncate">{candidate.name ?? candidate.email}</span>
                      {candidate.email && candidate.name && <span className="text-muted-foreground truncate text-xs">{candidate.email}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {invite?.(add)}
          <ul className="-mt-1 flex flex-col" data-testid="start-review-people">
            <PresentRows>
              {people.map((person) => (
                <li key={person.personId} className="flex min-h-12 items-center gap-2.5 border-b last:border-b-0" data-testid="start-review-person">
                  <PersonAvatar person={{ userId: person.personId, name: person.name }} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {person.name}
                      {(person.personId === me?.userId || person.label) && (
                        <span className="text-muted-foreground font-normal">{` · ${person.personId === me?.userId ? t('review.start.you') : person.label}`}</span>
                      )}
                    </span>
                    {person.external && <span className="text-muted-foreground block text-xs">{t('review.start.viaLink')}</span>}
                  </span>
                  <select
                    value={person.role}
                    onChange={(event) => setRole(person.personId, event.target.value as ReviewRole)}
                    aria-label={t('review.start.roleOf', { name: person.name })}
                    className="bg-card h-8 w-36 rounded-sm border px-2 text-sm pointer-coarse:h-11"
                    data-attr="start-review-role"
                  >
                    {REVIEW_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {t(`review.key.does.${role}`)}
                      </option>
                    ))}
                  </select>
                  {person.personId !== me?.userId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={t('review.start.remove', { name: person.name })}
                      onClick={() => remove(person.personId)}
                      data-attr="start-review-remove"
                    >
                      <X className="size-3.5" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </PresentRows>
          </ul>
          <div className="flex gap-3">
            <div ref={due} className="w-36 shrink-0">
              <label htmlFor={dueId} className="text-muted-foreground block text-xs font-medium">
                {t('review.start.due')}
              </label>
              <DateInput id={dueId} value={dueOn} year="next" min={localCalendarDay()} onChange={setDueOn} className="mt-1.5" data-testid="start-review-due" />
            </div>
            <label className="min-w-0 flex-1">
              <span className="text-muted-foreground text-xs font-medium">{t('review.start.note')}</span>
              <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} className="mt-1.5" data-testid="start-review-note" />
            </label>
          </div>
          <Arrival>
            {state === 'failed' && (
              <p role="alert" className="text-destructive text-sm">
                {t('review.start.failed')}
              </p>
            )}
          </Arrival>
          <DialogFooter>
            {editing && (
              <Button type="button" variant="ghost" className="mr-auto" disabled={state === 'sending'} onClick={() => void closeRound()} data-attr="start-review-close-round">
                {t('review.start.closeRound')}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-attr="start-review-cancel">
              {t('review.start.cancel')}
            </Button>
            <Button type="button" disabled={state === 'sending'} onClick={() => void submit()} data-attr="start-review-submit" data-testid="start-review-submit">
              {editing ? t('review.start.save') : t('review.start.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
