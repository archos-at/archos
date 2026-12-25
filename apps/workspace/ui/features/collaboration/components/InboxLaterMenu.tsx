'use client'

import type { JSX, ReactElement } from 'react'
import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { WhileOpen } from '@/components/ui/while-open'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { addCalendarDays, localCalendarDay } from '@/lib/format'
import { SNOOZE_MAX_DAYS } from '@/lib/inbox/inbox-state'
import { laterChoices, morningOf } from '../lib/inbox-later'
import { formatReturn } from '../lib/inbox-return-time'

export interface InboxLaterMenuProps {
  onLater: (until: Date) => void
  children: ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
  align?: 'start' | 'end'
  /** Who sees the day that is picked, because they are the one waiting. */
  toldTo?: string | null
}

export function InboxLaterMenu({ onLater, children, open, onOpenChange, align = 'end', toldTo = null }: InboxLaterMenuProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const [onADay, setOnADay] = useState(false)
  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="min-w-64" data-testid="inbox-later-menu">
          {toldTo && <DropdownMenuLabel className="text-muted-foreground max-w-64 text-pretty font-normal">{t('inbox.later.toldTo', { name: toldTo })}</DropdownMenuLabel>}
          {laterChoices().map(({ choice, at }) => (
            <DropdownMenuItem key={choice} onSelect={() => onLater(at)} data-testid={`inbox-later-${choice}`}>
              <span className="flex-1">{t(`inbox.later.${choice}`)}</span>
              <span className="text-muted-foreground tabular-nums text-xs">{formatReturn(at.toISOString(), locale)}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOnADay(true)} data-testid="inbox-later-day">
            <CalendarDays aria-hidden />
            {t('inbox.later.day')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <WhileOpen value={onADay}>
        {(_, open) => (
          <Dialog open={open} onOpenChange={setOnADay}>
            <LaterDay
              onCancel={() => setOnADay(false)}
              onLater={(at) => {
                setOnADay(false)
                onLater(at)
              }}
            />
          </Dialog>
        )}
      </WhileOpen>
    </>
  )
}

function LaterDay({ onLater, onCancel }: { onLater: (until: Date) => void; onCancel: () => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const today = localCalendarDay()
  const [day, setDay] = useState('')
  const at = day ? morningOf(day) : null
  return (
    <DialogContent className="sm:max-w-sm" data-testid="inbox-later-dialog">
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          if (at) onLater(at)
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('inbox.later.dayTitle')}</DialogTitle>
          <DialogDescription>{t('inbox.later.dayHint')}</DialogDescription>
        </DialogHeader>
        <DateInput value={day} onChange={setDay} year="next" min={addCalendarDays(today, 1)} max={addCalendarDays(today, SNOOZE_MAX_DAYS - 1)} aria-label={t('inbox.later.day')} data-testid="inbox-later-date" />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel} data-attr="inbox-later-cancel">
            {t('inbox.mark.cancel')}
          </Button>
          <Button type="submit" disabled={!at} data-testid="inbox-later-confirm">
            {t('inbox.later.confirm')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
