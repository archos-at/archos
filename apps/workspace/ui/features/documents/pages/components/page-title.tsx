'use client'

import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type JSX, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { MAX_PAGE_TITLE, fitForPageTitle } from '@/lib/pages/page-limits'
import { cn } from '@/lib/utils'
import { takeTypedAhead } from '../lib/new-page-opening'
import { isUntitled } from '../lib/page-place'
import { isOnLastLine } from '../lib/title-lines'
import { PAGE_GUTTER, PAGE_TITLE } from '../lib/page-surface'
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
const nameOf = (words: string): string => words.replace(/\s+/g, ' ').trim()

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
  const parted = useRef({ kept: '', rest: '' })
  const show = (next: string): void => {
    latest.current = next
    setValue(next)
  }
  const named = useRef(title)
  useEffect(() => {
    const isResting = !writing.current || nameOf(latest.current) === typed(named.current)
    named.current = title
    if (isResting) show(typed(title))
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
  const nameTyped = (): string => nameOf(latest.current)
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
      takeBack: (rest) => {
        const { kept } = parted.current
        const before = parted.current.rest === rest && nameOf(kept) === nameTyped() ? kept : latest.current
        parted.current = { kept: before, rest }
        write(before + rest, before.length)
      },
      giveAgain: (rest) => {
        const { kept } = parted.current
        if (parted.current.rest !== rest || nameOf(kept + rest) !== nameTyped()) return
        show(kept)
        if (nameTyped() !== '') void onRename(nameTyped())
      },
    }
  })
  const look = cn(PAGE_TITLE, 'text-balance')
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
          const isMarking = event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
          const isLeaving = event.key === 'ArrowDown' && !isMarking && isOnLastLine(event.currentTarget)
          if (event.nativeEvent.isComposing || (event.key !== 'Enter' && !isLeaving)) return
          event.preventDefault()
          const { selectionStart, selectionEnd } = event.currentTarget
          const kept = latest.current.slice(0, selectionStart)
          if (isLeaving || kept.trim() === '') return onDone('')
          const carried = latest.current.slice(selectionEnd)
          parted.current = { kept, rest: carried }
          show(kept)
          onDone(carried)
        }}
      />
    </div>
  )
}
