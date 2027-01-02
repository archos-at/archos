import { useEffect, useEffectEvent, type RefObject } from 'react'
import { LEADER_KEY, LEADER_TIMEOUT_MS } from '@/components/shell/shortcuts'
import { startsText, typing } from '@/components/ui/typing-target'
import { useShortcutsPreference } from '@/hooks/use-shortcuts-preference'
import { filesMeant } from '@/shared/utils/clipboard-files'
import { applyEdit } from '../lib/composer-newline'

const COLUMN = '[data-chat-column]'
const OVER_THE_CHAT = '[role="dialog"], [role="alertdialog"], [role="menu"]'
const READS_LETTERS = '[contenteditable]:not([contenteditable="false"]), [role="listbox"], [role="radiogroup"], [role="slider"], [role="tree"], [role="grid"]'
const CHEATSHEET_KEY = '?'

interface TypeIntoComposerInput {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  composerRootRef: RefObject<HTMLDivElement | null>
  enabled: boolean
  fileBeside: boolean
  attachFiles: (files: File[]) => void
}

function letBrowserWriteAtEnd(field: HTMLTextAreaElement): void {
  field.focus({ preventScroll: true })
  field.setSelectionRange(field.value.length, field.value.length)
}

function writeAtEnd(field: HTMLTextAreaElement, text: string): void {
  applyEdit(field, { from: field.value.length, to: field.value.length, insert: text })
}

export function useTypeIntoComposer({ textareaRef, composerRootRef, enabled, fileBeside, attachFiles }: TypeIntoComposerInput): void {
  const { enabled: shortcuts } = useShortcutsPreference()

  const fieldFor = useEffectEvent((target: EventTarget | null): HTMLTextAreaElement | null => {
    const field = textareaRef.current
    if (!enabled || !field || field.disabled || typing(target) || !(target instanceof Element)) return null
    if (document.querySelector(OVER_THE_CHAT)) return null
    if (target === document.body) return fileBeside ? null : field
    const column = composerRootRef.current?.closest(COLUMN)
    return column?.contains(target) && !target.closest(READS_LETTERS) ? field : null
  })
  const takesLeader = useEffectEvent((key: string) => shortcuts && key === LEADER_KEY)
  const takesCheatsheet = useEffectEvent((key: string) => shortcuts && key === CHEATSHEET_KEY)
  const attach = useEffectEvent((files: File[]) => attachFiles(files))

  useEffect(() => {
    let leaderAt: number | null = null
    let afterLeaderKey: { event: KeyboardEvent; field: HTMLTextAreaElement } | null = null

    /** A shortcut may still take the key after the leader, so it is written once every listener has seen it. */
    const writeAfterLeader = (): void => {
      if (!afterLeaderKey) return
      const { event, field } = afterLeaderKey
      afterLeaderKey = null
      if (!event.defaultPrevented) writeAtEnd(field, LEADER_KEY + event.key)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      writeAfterLeader()
      if (event.key === 'Shift') return
      const afterLeader = leaderAt !== null && event.timeStamp - leaderAt <= LEADER_TIMEOUT_MS
      leaderAt = null
      if (!startsText(event) || event.repeat || event.isComposing) return
      const field = fieldFor(event.target)
      if (!field) return
      if (afterLeader) {
        if (event.key.length !== 1) return
        afterLeaderKey = { event, field }
        setTimeout(writeAfterLeader)
        return
      }
      if (takesLeader(event.key)) {
        leaderAt = event.timeStamp
        return
      }
      if (takesCheatsheet(event.key)) return
      letBrowserWriteAtEnd(field)
    }

    const onPaste = (event: ClipboardEvent): void => {
      if (event.defaultPrevented || typing(event.target)) return
      // A paste is sent to where the selection was last, which may lie far from the focus.
      const field = fieldFor(document.activeElement)
      if (!field) return
      const files = filesMeant(event.clipboardData)
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (files.length === 0 && text === '') return
      event.preventDefault()
      if (files.length === 0) return writeAtEnd(field, text)
      field.focus({ preventScroll: true })
      attach(files)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}
