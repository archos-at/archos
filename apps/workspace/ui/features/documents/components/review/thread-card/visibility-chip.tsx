'use client'

import { useRef, useState, type JSX } from 'react'
import { ChevronDown, Eye, Lock } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { SHARED_WITH_ALL, type AnnotationView } from '@/lib/annotations/types'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../../hooks/use-document-review'

/** "MEP, Structural": each guest by their trade, or by name when they have none. */
export function visibleTo(sharedWith: readonly string[], people: readonly ReviewPersonView[]): string[] {
  const guests = people.filter((person) => person.external)
  const shown = sharedWith.includes(SHARED_WITH_ALL) ? guests : guests.filter((person) => sharedWith.includes(person.personId))
  return shown.map((person) => person.label ?? person.name)
}

/** Who outside the office sees this item, said only while a round has guests: the office always does. Who may edit the item sets it. */
export function VisibilityChip({ review, annotation }: { review: DocumentReview; annotation: AnnotationView }): JSX.Element {
  const [failed, setFailed] = useState(false)
  return (
    <VisibilityPicker
      people={review.round.review?.people ?? []}
      sharedWith={annotation.sharedWith ?? []}
      editable={annotation.canEdit}
      failed={failed}
      onChange={async (next) => {
        setFailed(false)
        try {
          await review.update(annotation.id, { sharedWith: next })
        } catch {
          setFailed(true)
        }
      }}
    />
  )
}

export function VisibilityPicker({
  people,
  sharedWith,
  editable,
  failed = false,
  onChange,
}: {
  people: readonly ReviewPersonView[]
  sharedWith: readonly string[]
  editable: boolean
  failed?: boolean
  onChange: (sharedWith: string[]) => void | Promise<void>
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [asked, setAsked] = useState<readonly string[] | null>(null)
  const sending = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef<readonly string[] | null>(null)
  const shown = asked ?? sharedWith
  const guests = people.filter((person) => person.external)
  const names = visibleTo(shown, people)
  const officeOnly = names.length === 0
  if (guests.length === 0 || (officeOnly && !editable)) return null
  const Icon = officeOnly ? Lock : Eye
  const text = officeOnly ? t('review.visibility.officeOnly') : t('review.visibility.visibleTo', { names: names.join(', ') })
  const chip = (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs" data-testid="thread-visibility">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="inline-block max-w-full truncate">{text}</span>
    </span>
  )
  if (!editable) return <span className="text-muted-foreground flex min-w-0 px-1.5">{chip}</span>
  const toggle = (personId: string, on: boolean) => {
    const current = shown.includes(SHARED_WITH_ALL) ? guests.map((guest) => guest.personId) : [...shown]
    const next = on ? [...new Set([...current, personId])] : current.filter((id) => id !== personId)
    latest.current = next
    setAsked(next)
    sending.current = sending.current
      .then(() => onChange(next))
      .finally(() => {
        if (latest.current === next) setAsked(null)
      })
  }
  return (
    <Popover>
      <PopoverTrigger
        className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'min-w-0 gap-1 px-2.5')}
        data-attr="thread-visibility-edit"
      >
        {chip}
        <ChevronDown className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <p className="text-muted-foreground px-2 pt-1 pb-2 text-xs">{t('review.visibility.hint')}</p>
        <ul>
          {guests.map((guest) => (
            <li key={guest.personId}>
              <label className="hover:bg-hover flex min-h-9 items-center gap-2.5 rounded-sm px-2 text-sm pointer-coarse:min-h-11">
                <Checkbox
                  checked={shown.includes(SHARED_WITH_ALL) || shown.includes(guest.personId)}
                  onCheckedChange={(checked) => toggle(guest.personId, checked === true)}
                  data-attr="thread-visibility-guest"
                />
                <span className="min-w-0 flex-1 truncate">{guest.name}</span>
                {guest.label && <span className="text-muted-foreground text-xs">{guest.label}</span>}
              </label>
            </li>
          ))}
        </ul>
        <Arrival>
          {failed && (
            <p role="alert" className="text-destructive px-2 pt-1 text-xs">
              {t('review.actionFailed')}
            </p>
          )}
        </Arrival>
      </PopoverContent>
    </Popover>
  )
}
