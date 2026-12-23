'use client'

import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type JSX, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { MAX_PAGE_TITLE, fitForPageTitle } from '@/lib/pages/page-limits'
import { cn } from '@/lib/utils'
import { takeTypedAhead } from '../lib/new-page-opening'
import { isUntitled } from '../lib/page-place'
import { PAGE_GUTTER } from '../lib/page-surface'
import type { CaretBeside } from '../lib/page-top'

function growToText(element: HTMLTextAreaElement): void {
  element.style.height = 'auto'
  element.style.height = `${element.scrollHeight}px`
}

function typedInto(element: HTMLTextAreaElement): string {
  const caret = element.selectionStart
  const fit = fitForPageTitle(element.value)
  if (fit !== element.value) {
    element.value = fit
    element.setSelectionRange(caret, caret)
  }
  return fit
}

const typed = (title: string): string => (isUntitled(title) ? '' : title)

export interface PageTitleHandle {
  readonly takeBack: (rest: string) => void
  readonly giveAgain: (rest: string) => void
}

export function PageTitle({
  field,
  handle,
  title,
  editable,
  autoFocus,
  onType,
  onRename,
  onDone,
}: {
  field: RefObject<HTMLTextAreaElement | null>
  handle?: Ref<PageTitleHandle>
  title: string
  editable: boolean
  autoFocus: boolean
  onType: (title: string) => void
  onRename: (title: string) => Promise<string>
  onDone: (carried: string, caret?: CaretBeside) => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [value, setValue] = useState(typed(title))
  const latest = useRef(value)
  const writing = useRef(false)
  const show = (next: string): void => {
    latest.current = next
    setValue(next)
  }
  useEffect(() => {
    if (!writing.current) show(typed(title))
  }, [title])
  const startNaming = useEffectEvent(() => {
    field.current?.focus()
    const ahead = takeTypedAhead()
    if (ahead.title) {
      writing.current = true
      show(fitForPageTitle(ahead.title).slice(0, MAX_PAGE_TITLE))
      onType(nameTyped())
    }
    if (ahead.text !== null) onDone(ahead.text, 'after')
  })
  useEffect(() => {
    if (autoFocus) startNaming()
  }, [autoFocus])
  useLayoutEffect(() => {
    if (field.current) growToText(field.current)
  }, [field, value])
  useEffect(() => {
    const element = field.current
    if (!element) return
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      growToText(element)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [field])
  const nameTyped = (): string => latest.current.replace(/\s+/g, ' ').trim()
  const finish = (): void => {
    writing.current = false
    const next = nameTyped()
    if (next === '') show(typed(title))
    else void onRename(next).then((given) => (writing.current ? undefined : show(typed(given))))
  }
  useImperativeHandle(handle, () => {
    const write = (next: string, caret: number): void => {
      writing.current = true
      flushSync(() => show(next))
      onType(nameTyped())
      field.current?.focus()
      field.current?.setSelectionRange(caret, caret)
    }
    return {
      takeBack: (rest) => write(latest.current + rest, latest.current.length),
      giveAgain: (rest) => {
        if (!latest.current.endsWith(rest)) return
        const kept = latest.current.slice(0, -rest.length)
        show(kept)
        if (kept.trim() !== '') void onRename(kept.trim())
      },
    }
  })
  const look = 'text-foreground w-full bg-transparent text-3xl leading-tight font-medium text-balance break-words'
  if (!editable) return <h1 className={cn(PAGE_GUTTER, look)}>{title}</h1>
  return (
    <div className={PAGE_GUTTER} role="heading" aria-level={1}>
      <textarea
        ref={field}
        rows={1}
        value={value}
        maxLength={MAX_PAGE_TITLE}
        aria-label={t('title')}
        placeholder={t('untitled')}
        className={cn(look, 'placeholder:text-muted-foreground/60 block resize-none overflow-hidden outline-none!')}
        data-testid="page-title"
        onChange={(event) => {
          writing.current = true
          show(typedInto(event.target))
          onType(nameTyped())
        }}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key !== 'Enter' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const { selectionStart, selectionEnd } = event.currentTarget
          const kept = latest.current.slice(0, selectionStart)
          if (event.key === 'ArrowDown' || kept.trim() === '') return onDone('')
          const carried = latest.current.slice(selectionEnd)
          show(kept)
          onDone(carried)
        }}
      />
    </div>
  )
}
