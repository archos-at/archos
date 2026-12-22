'use client'

import type { JSX } from 'react'
import { useEffect, useRef } from 'react'
import { useTranslations } from '@/i18n'
import { researchCopy } from '@/i18n/namespaces/research'
import { WAITING_FIELD_ATTRIBUTE, expectChat, stopExpectingChat, useChatOnItsWay } from '../waiting-text'

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"]'

const startsText = (event: KeyboardEvent): boolean =>
  !event.ctrlKey &&
  !event.metaKey &&
  !event.defaultPrevented &&
  event.key !== ' ' &&
  (event.key.length === 1 || event.key === 'Dead' || event.key === 'Process')

export function WaitingTextField(): JSX.Element {
  const t = useTranslations(researchCopy)
  const waiting = useChatOnItsWay((state) => state.onItsWay !== null)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      const leads =
        link instanceof HTMLAnchorElement &&
        link.origin === window.location.origin &&
        link.target !== '_blank' &&
        expectChat(new URL(link.href), event.detail > 0)
      if (!leads) stopExpectingChat()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!useChatOnItsWay.getState().onItsWay || !startsText(event)) return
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

  return (
    <textarea
      ref={ref}
      {...{ [WAITING_FIELD_ATTRIBUTE]: '' }}
      tabIndex={-1}
      aria-hidden={!waiting}
      aria-label={t('inputArea.chatMessageInput')}
      className="sr-only"
    />
  )
}
