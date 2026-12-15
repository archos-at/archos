'use client'

import { useState, type JSX } from 'react'
import { CalendarDays, Eye, User } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { SHARED_WITH_ALL, type AnnotationView } from '@/lib/annotations/types'
import { localCalendarDay } from '@/lib/format'
import { useDocumentAssignees } from '../../../hooks/use-document-assignees'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { reviewToast } from '../review-toaster'

const dayAfter = (days: number): string => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return localCalendarDay(date)
}

export function MarkSubmenu({ entry, annotation, review }: { entry: 'assignee' | 'due' | 'visibleTo'; annotation: AnnotationView; review: DocumentReview }): JSX.Element {
  const t = useTranslations(filesCopy)
  const failed = () => toast.error(t('review.actionFailed'), reviewToast())
  const [saving, setSaving] = useState(false)
  const update = (changes: Parameters<DocumentReview['update']>[1]) => {
    setSaving(true)
    void review
      .update(annotation.id, changes)
      .catch(failed)
      .finally(() => setSaving(false))
  }
  const [assignees] = useDocumentAssignees(review.documentId, entry === 'assignee')
  const [Icon, label, attr] = entry === 'assignee' ? [User, t('review.menu.assignee'), 'sheet-menu-assignee'] : entry === 'due' ? [CalendarDays, t('review.menu.due'), 'sheet-menu-due'] : [Eye, t('review.menu.visibleTo'), 'sheet-menu-visible']
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-attr={attr}>
        <Icon aria-hidden />
        {label}
      </DropdownMenuSubTrigger>
      {entry === 'assignee' ? (
        <AssigneeChoice annotation={annotation} assignees={assignees} update={update} />
      ) : entry === 'due' ? (
        <DropdownMenuSubContent className="w-48">
          <DropdownMenuRadioGroup value={annotation.dueOn ?? ''} onValueChange={(value) => update({ dueOn: value || null })}>
            <DropdownMenuRadioItem value={dayAfter(0)}>{t('review.menu.today')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value={dayAfter(1)}>{t('review.menu.tomorrow')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value={dayAfter(7)}>{t('review.menu.nextWeek')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="">{t('review.menu.noDue')}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      ) : (
        <GuestChoice annotation={annotation} review={review} update={update} saving={saving} />
      )}
    </DropdownMenuSub>
  )
}

type Update = (changes: Parameters<DocumentReview['update']>[1]) => void

function AssigneeChoice({ annotation, assignees, update }: { annotation: AnnotationView; assignees: ReturnType<typeof useDocumentAssignees>[0]; update: Update }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <DropdownMenuSubContent className="max-h-72 w-56">
      <DropdownMenuRadioGroup value={annotation.assigneeUserId ?? ''} onValueChange={(value) => update({ assigneeUserId: value || null })}>
        <DropdownMenuRadioItem value="">{t('review.menu.nobody')}</DropdownMenuRadioItem>
        {assignees.map((person) => (
          <DropdownMenuRadioItem key={person.userId} value={person.userId}>
            {person.name ?? person.email ?? person.userId}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuSubContent>
  )
}

/** Each guest box writes the whole list, so the boxes wait for one write to land before the next starts from it. */
function GuestChoice({ annotation, review, update, saving }: { annotation: AnnotationView; review: DocumentReview; update: Update; saving: boolean }): JSX.Element {
  const guests = (review.round.review?.people ?? []).filter((person) => person.external)
  const shared = annotation.sharedWith ?? []
  const current = shared.includes(SHARED_WITH_ALL) ? guests.map((each) => each.personId) : shared
  return (
    <DropdownMenuSubContent className="w-56">
      {guests.map((guest) => (
        <DropdownMenuCheckboxItem
          key={guest.personId}
          checked={shared.includes(SHARED_WITH_ALL) || shared.includes(guest.personId)}
          disabled={saving}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={(checked) => update({ sharedWith: checked ? [...new Set([...current, guest.personId])] : current.filter((id) => id !== guest.personId) })}
        >
          {guest.label ? `${guest.name} · ${guest.label}` : guest.name}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuSubContent>
  )
}
