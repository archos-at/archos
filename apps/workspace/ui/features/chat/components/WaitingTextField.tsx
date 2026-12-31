'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { ReceiptWord } from '@/components/motion/swap'
import { useAuth } from '@/adapters/auth'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { researchCopy } from '@/i18n/namespaces/research'
import { cn } from '@/lib/utils'
import { onSignOut } from '@/shared/session/sign-out'
import {
  WAITING_FIELD_ATTRIBUTE,
  belongTo,
  discardKept,
  dropWaitingText,
  expectChat,
  restoreKeptText,
  setTextAside,
  storeKeptText,
  textOwner,
  useWaitingText,
  type KeptText,
} from '../waiting-text'

export const GIVES_UP_AFTER_MS = 10_000
export const SHOWN_AFTER_MS = 700

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"]'

const startsText = (event: KeyboardEvent): boolean =>
  !event.ctrlKey &&
  !event.metaKey &&
  !event.defaultPrevented &&
  event.key !== ' ' &&
  (event.key.length === 1 || event.key === 'Dead' || event.key === 'Process')

export function WaitingTextField(): JSX.Element {
  const t = useTranslations(researchCopy)
  const pathname = usePathname()
  const onItsWay = useWaitingText((state) => state.onItsWay)
  const kept = useWaitingText((state) => state.kept)
  const { user, organizationId } = useAuth()
  const owner = textOwner(user?.id, organizationId)
  const pathnameRef = useRef(pathname)
  const ref = useRef<HTMLTextAreaElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState('')
  const writing = onItsWay !== null && typed !== ''
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      if (target && cardRef.current?.contains(target)) return
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = target?.closest('a[href]')
      const leads =
        link instanceof HTMLAnchorElement &&
        link.origin === window.location.origin &&
        link.target !== '_blank' &&
        expectChat(new URL(link.href), pathnameRef.current, event.detail > 0)
      if (!leads) setTextAside()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!useWaitingText.getState().onItsWay || !startsText(event)) return
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return
      event.stopPropagation()
      ref.current?.focus({ preventScroll: true })
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  useEffect(() => {
    if (!owner) return
    belongTo(owner)
    restoreKeptText(owner)
    const store = (): void => storeKeptText(owner)
    window.addEventListener('pagehide', store)
    return () => window.removeEventListener('pagehide', store)
  }, [owner])

  useEffect(() => onSignOut(dropWaitingText), [])

  useEffect(() => {
    pathnameRef.current = pathname
    if (onItsWay && pathname !== onItsWay.pathname && pathname !== onItsWay.leftFrom) setTextAside()
  }, [onItsWay, pathname])

  useEffect(() => {
    if (!onItsWay) return
    const end = setTimeout(setTextAside, GIVES_UP_AFTER_MS)
    return () => clearTimeout(end)
  }, [onItsWay, typed])

  useEffect(() => {
    if (!writing) return
    const show = setTimeout(() => setShown(true), SHOWN_AFTER_MS)
    return () => {
      clearTimeout(show)
      setShown(false)
    }
  }, [writing])

  return (
    <div
      ref={cardRef}
      className={cn(
        shown || kept.length > 0
          ? 'animate-arrive bg-popover text-popover-foreground fixed inset-x-4 top-16 z-50 flex flex-col sm:left-auto sm:w-96 gap-3 rounded-overlay p-4 text-sm shadow-md'
          : 'sr-only'
      )}
    >
      <div className={cn('flex flex-col gap-1.5', !shown && 'sr-only')}>
        <p className="text-muted-foreground" aria-hidden={!shown}>
          {t('waitingText.onItsWay')}
        </p>
        <textarea
          ref={ref}
          {...{ [WAITING_FIELD_ATTRIBUTE]: '' }}
          tabIndex={-1}
          rows={3}
          aria-hidden={onItsWay === null}
          aria-label={t('inputArea.chatMessageInput')}
          onInput={(event) => setTyped(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' && event.key !== 'Tab') return
            event.stopPropagation()
            setTextAside()
          }}
          className="bg-sheet max-h-40 resize-none rounded-control border px-3 py-2 text-sm pointer-coarse:text-base"
        />
      </div>
      <div role="status" className="flex flex-col gap-3">
        {kept.map((entry) => (
          <Kept key={`${entry.chat.pathname}:${entry.chat.session}:${entry.chat.startsNew}`} entry={entry} />
        ))}
      </div>
    </div>
  )
}

function Kept({ entry }: { entry: KeptText }): JSX.Element {
  const t = useTranslations(researchCopy)
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(entry.text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="flex flex-col gap-2" data-testid="kept-text">
      <p className="text-muted-foreground">{t('waitingText.kept')}</p>
      <p className="max-h-32 overflow-y-auto break-words whitespace-pre-wrap">{entry.text}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" data-attr="kept-text-copy" onClick={() => void copy()}>
          <ReceiptWord done={copied} word={t('waitingText.copy')} doneWord={t('waitingText.copied')} />
        </Button>
        <Button type="button" size="sm" variant="ghost" data-attr="kept-text-discard" onClick={() => discardKept(entry)}>
          {t('waitingText.discard')}
        </Button>
      </div>
    </div>
  )
}
