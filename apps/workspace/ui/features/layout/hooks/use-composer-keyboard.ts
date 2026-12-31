import { useCallback, useEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { useChatStore } from '@/features/chat/store'
import { canvasStepBack } from '@/shared/canvas-beside'
import { pickerKeyDown } from '@/shared/utils/picker-key-down'
import { applyEdit, entersNewlineByDefault, newlineEdit } from '../lib/composer-newline'
import type { MentionPickerHandle } from '@/features/collaboration/components/MentionPicker'
import type { useDocumentReference } from '@/features/search'
import type { useSlashCommand } from '@/features/skills/hooks/use-slash-command'
import type { useComposerSubmit } from './use-composer-submit'

interface ComposerKeyboardInput {
  slash: ReturnType<typeof useSlashCommand>
  reference: ReturnType<typeof useDocumentReference>
  handleSubmit: ReturnType<typeof useComposerSubmit>['handleSubmit']
  mentionPickerOpen: boolean
  mentionPickerRef: RefObject<MentionPickerHandle | null>
  setMentionDismissed: (value: boolean) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  composerRootRef: RefObject<HTMLDivElement | null>
  showStop: boolean
  cannotContribute: boolean
  /** Puts the question asked last into the empty field; false when there is none. */
  recallQuestion: () => boolean
}

export function useComposerKeyboard({
  slash,
  reference,
  handleSubmit,
  mentionPickerOpen,
  mentionPickerRef,
  setMentionDismissed,
  textareaRef,
  composerRootRef,
  showStop,
  cannotContribute,
  recallQuestion,
}: ComposerKeyboardInput) {
  const stopStreaming = useChatStore((s) => s.stopStreaming)

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      const submit = (): void => void handleSubmit()

      if (slash.handleKeyDown(e, submit)) return
      if (reference.handleKeyDown(e, submit)) return

      const dismiss = (): void => {
        setMentionDismissed(true)
        textareaRef.current?.focus()
      }
      if (mentionPickerOpen && pickerKeyDown(e, mentionPickerRef.current, { dismiss, submit })) return

      if (e.key === 'Escape') {
        const stopsTheAnswer = showStop && !cannotContribute
        if (stopsTheAnswer || e.nativeEvent.defaultPrevented || e.currentTarget.value.trim() !== '') return
        const field = e.currentTarget
        if (!canvasStepBack()) return
        e.preventDefault()
        e.stopPropagation()
        const stayInTheField = () => field.focus({ preventScroll: true })
        stayInTheField()
        requestAnimationFrame(stayInTheField)
        return
      }

      if (e.key === 'ArrowUp' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.currentTarget.value === '') {
        if (recallQuestion()) e.preventDefault()
        return
      }

      if (e.key !== 'Enter') return
      if (e.shiftKey || (entersNewlineByDefault() && !e.metaKey && !e.ctrlKey)) {
        const field = e.currentTarget
        const edit = newlineEdit(field.value, field.selectionStart, field.selectionEnd)
        if (!edit) return
        e.preventDefault()
        applyEdit(field, edit)
        return
      }
      if (e.repeat) {
        e.preventDefault()
        return
      }
      e.preventDefault()
      submit()
    },
    [handleSubmit, mentionPickerOpen, slash, reference, showStop, cannotContribute, recallQuestion]
  )

  const composerHadFocusRef = useRef(false)
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      composerHadFocusRef.current =
        e.target instanceof Node && (composerRootRef.current?.contains(e.target) ?? false)
    }
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Node && composerRootRef.current?.contains(e.target)) return
      composerHadFocusRef.current = false
    }
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('click', onClick, true)
    }
  }, [])

  useEffect(() => {
    if (!showStop || cannotContribute) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      const target = e.target
      const fromComposer =
        (target === document.body && composerHadFocusRef.current) ||
        (target instanceof Node && (composerRootRef.current?.contains(target) ?? false))
      if (!fromComposer) return
      e.preventDefault()
      stopStreaming?.()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [showStop, cannotContribute, stopStreaming])

  return { handleKeyDown }
}
