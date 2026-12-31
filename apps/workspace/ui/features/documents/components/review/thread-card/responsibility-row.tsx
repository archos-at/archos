'use client'

import { PresentChips } from '@/components/motion/presence-list'
import type { JSX } from 'react'
import { CalendarClock, UserRoundPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { AssignPopover } from '../../assign-popover'
import type { FileAssignee } from '../../../file-types'
import { MetaChip } from './meta-chip'

/** What can be done about who holds it: pass it on, or take it from them. The holder is named once, in the line under the number. */
export function ResponsibilityRow({
  documentId,
  assigneeUserId,
  assigneeName,
  dueOn,
  editable,
  canPickAssignee,
  self,
  onAssignee,
  onDueOn,
  closed = false,
}: {
  documentId: string
  assigneeUserId: string | null
  assigneeName: string | null
  dueOn: string | null
  editable: boolean
  canPickAssignee: boolean
  self: FileAssignee | null
  onAssignee: (person: FileAssignee | null) => void
  onDueOn: (day: string | null) => void
  closed?: boolean
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const handsOn = canPickAssignee && editable
  if (!handsOn && !dueOn) return null
  const overdue = !closed && dueOn !== null && dueOn < localCalendarDay()
  return (
    <div className="flex flex-wrap items-center gap-2">
      {handsOn && (
        <AssignPopover
          documentId={documentId}
          assignees={assigneeUserId ? [{ userId: assigneeUserId, name: assigneeName, email: null, profilePictureUrl: null }] : []}
          pickOnly
          access="write"
          self={self}
          onPick={onAssignee}
          onClear={assigneeUserId ? () => onAssignee(null) : undefined}
          onChanged={() => undefined}
          trigger={
            <Button type="button" variant="secondary" size="sm" data-testid="thread-hand-on" data-attr="assign-open">
              <UserRoundPlus className="size-3.5" aria-hidden />
              {t('review.handOn')}
            </Button>
          }
        />
      )}
      <PresentChips>
        {dueOn && (
          <span key="due" className="inline-flex max-w-full min-w-0">
            <MetaChip
              icon={CalendarClock}
              data-testid="thread-due"
              set
              tone={overdue ? 'urgent' : undefined}
              disabled
              onClear={editable ? () => onDueOn(null) : undefined}
              clearLabel={t('review.clearDue')}
            >
              <span className="inline-block max-w-full truncate align-bottom">{`${t('review.due')} ${formatShortDay(dueOn, locale)}${overdue ? ` · ${t('review.overdue')}` : ''}`}</span>
            </MetaChip>
          </span>
        )}
      </PresentChips>
    </div>
  )
}
