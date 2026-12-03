'use client'

import { useId, useState, type JSX } from 'react'
import { ChevronDown, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useLocale, useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import {
  MAX_SET_ASIDE_NOTE,
  SET_ASIDE_REASONS,
  type NotRaisedView,
  type SetAsideReason,
  type SetAsideView,
} from '@/lib/annotations/set-aside-wire'

/** One tap on a reason sets the finding aside; the line above it is optional and goes with the tap. */
export function SetAsidePicker({
  number,
  busy,
  onPick,
}: {
  number: number
  busy: boolean
  onPick: (reason: SetAsideReason, note: string | null) => Promise<boolean>
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [failed, setFailed] = useState(false)
  const noteId = useId()
  const pick = async (reason: SetAsideReason) => {
    if (busy) return
    setFailed(false)
    const done = await onPick(reason, note.trim() || null)
    if (done) {
      setOpen(false)
      setNote('')
    } else setFailed(true)
  }
  return (
    <Popover open={open} onOpenChange={(next) => {
        if (!next || !busy) setOpen(next)
      }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-disabled={busy || undefined}
          aria-label={t('setAside.actionLabel', { number })}
          data-attr="plan-check-finding-set-aside"
          data-testid="finding-set-aside"
        >
          {t('setAside.action')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-3" data-testid="finding-set-aside-reasons">
        <div className="flex flex-col gap-0.5">
          <p className="text-name">{t('setAside.title')}</p>
          <p className="text-meta text-muted-foreground">{t('setAside.hint')}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-meta text-muted-foreground">
            {t('setAside.note')}
          </label>
          <Input
            id={noteId}
            value={note}
            maxLength={MAX_SET_ASIDE_NOTE}
            placeholder={t('setAside.notePlaceholder')}
            onChange={(event) => setNote(event.target.value)}
            data-testid="finding-set-aside-note"
          />
        </div>
        <div role="group" aria-label={t('setAside.title')} className="flex flex-col gap-1.5">
          {SET_ASIDE_REASONS.map((reason) => (
            <Button
              key={reason}
              type="button"
              variant="secondary"
              size="sm"
              className="justify-start"
              aria-disabled={busy || undefined}
              onClick={() => void pick(reason)}
              data-attr={`plan-check-finding-set-aside-${reason}`}
              data-testid={`finding-set-aside-${reason}`}
            >
              {t(`setAside.reasons.${reason}`)}
            </Button>
          ))}
        </div>
        {failed && (
          <p role="alert" className="text-error text-meta">
            {t('setAside.failed')}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

function useShortDate(): (iso: string | null) => string | null {
  const { locale } = useLocale()
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  return (iso) => (iso ? format.format(new Date(iso)) : null)
}

/** Why a finding was set aside, who did it and when, with its undo. */
export function SetAsideLine({
  setAside,
  number,
  byName,
  at,
  busy,
  onUndo,
  failed = false,
}: {
  setAside: SetAsideView
  number: number
  byName?: string | null
  at?: string | null
  busy: boolean
  onUndo?: () => void
  failed?: boolean
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const date = useShortDate()(at ?? null)
  const who = byName && date ? t('setAside.byOn', { name: byName, date }) : (byName ?? date)
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="finding-set-aside-line">
      <span className="text-meta text-muted-foreground">
        {[t('setAside.state', { reason: t(`setAside.reasons.${setAside.reason}`) }), setAside.note, who].filter(Boolean).join(' · ')}
      </span>
      {onUndo && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="gap-1.5"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onUndo()
          }}
          aria-label={t('setAside.undoLabel', { number })}
          data-attr="plan-check-finding-set-aside-undo"
          data-testid="finding-set-aside-undo"
        >
          <Undo2 className="size-3.5" aria-hidden />
          {t('setAside.undo')}
        </Button>
      )}
      {failed && (
        <span role="alert" className="text-error text-meta" data-testid="finding-set-aside-undo-failed">
          {t('setAside.failed')}
        </span>
      )}
    </span>
  )
}

/** The quiet line a check says when it did not raise findings set aside earlier, with a way to see them and why. */
export function NotRaisedEarlier({
  items,
  documentName,
}: {
  items: readonly NotRaisedView[]
  documentName?: (documentId: string) => string
}): JSX.Element | null {
  const t = useTranslations(planChecksCopy)
  const date = useShortDate()
  if (items.length === 0) return null
  return (
    <details className="group/earlier text-meta text-muted-foreground" data-testid="not-raised-earlier">
      <summary
        className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
        data-attr="not-raised-earlier-show"
      >
        <span role="status">{t('setAside.earlier', { count: items.length })}</span>
        <span className="text-foreground inline-flex items-center gap-0.5 underline-offset-2 group-hover/earlier:underline">
          <span className="group-open/earlier:hidden">{t('setAside.earlierShow')}</span>
          <span className="hidden group-open/earlier:inline">{t('setAside.earlierHide')}</span>
          <ChevronDown className="size-3.5 transition-transform group-open/earlier:rotate-180 motion-reduce:transition-none" aria-hidden />
        </span>
      </summary>
      <ul className="mt-1.5 flex flex-col gap-2 border-l pl-3">
        {items.map((item) => {
          const when = date(item.setAsideAt)
          const who = item.setAsideByName && when ? t('setAside.byOn', { name: item.setAsideByName, date: when }) : (item.setAsideByName ?? when)
          return (
            <li key={item.annotationId} className="flex flex-col" data-testid="not-raised-earlier-item">
              <span className="text-foreground text-sm">{item.body}</span>
              <span>
                {[
                  t('view.mark', { number: item.number }),
                  documentName?.(item.documentId) || null,
                  t('view.page', { page: item.page }),
                  t(`setAside.reasons.${item.reason}`),
                  item.note,
                  who,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
