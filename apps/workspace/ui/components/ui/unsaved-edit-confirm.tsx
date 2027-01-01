'use client'

import type { FormEvent, JSX } from 'react'
import { useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'

export interface UnsavedEditGuard {
  /** Answers false when it kept the window open to ask first. */
  onOpenChange: (open: boolean) => boolean
  question: JSX.Element
}

export function useUnsavedEditGuard({
  dirty,
  onOpenChange,
}: {
  dirty: boolean | (() => boolean)
  onOpenChange: (open: boolean) => void
}): UnsavedEditGuard {
  const [asking, setAsking] = useState(false)
  const guarded = (next: boolean): boolean => {
    if (next || !(typeof dirty === 'function' ? dirty() : dirty)) {
      onOpenChange(next)
      return true
    }
    setAsking(true)
    return false
  }
  return {
    onOpenChange: guarded,
    question: (
      <UnsavedEditConfirm
        open={asking}
        onOpenChange={setAsking}
        onConfirm={() => {
          setAsking(false)
          onOpenChange(false)
        }}
      />
    ),
  }
}

type TextField = HTMLInputElement | HTMLTextAreaElement

const isTextField = (target: EventTarget): target is TextField =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.getAttribute('enterkeyhint') !== 'search' && !['checkbox', 'radio', 'file', 'range'].includes(target.type))

const textIn = (field: Element): string => (isTextField(field) ? field.value : (field.textContent ?? ''))

/** A window's own „Cancel“ is meant and does not ask, so it calls the caller's `onOpenChange`, not the guarded one. */
export function useTypedTextGuard(onOpenChange: (open: boolean) => void): UnsavedEditGuard & { onInputCapture: (event: FormEvent) => void } {
  const typedIn = useRef(new Set<Element>())
  const guard = useUnsavedEditGuard({
    dirty: () => [...typedIn.current].some((field) => field.isConnected && textIn(field).trim() !== ''),
    onOpenChange,
  })
  return {
    ...guard,
    onInputCapture: ({ target }) => {
      if (isTextField(target) || (target instanceof HTMLElement && target.isContentEditable)) typedIn.current.add(target)
    },
  }
}

export function UnsavedEditConfirm({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}): JSX.Element {
  const t = useTranslations(commonCopy)
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="warning"
      title={t('unsavedEdit.title')}
      description={t('unsavedEdit.text')}
      confirmLabel={t('unsavedEdit.confirm')}
      cancelLabel={t('unsavedEdit.keep')}
      onConfirm={onConfirm}
      confirmTestId="unsaved-edit-confirm"
    />
  )
}
