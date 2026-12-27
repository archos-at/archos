import { useCallback, useRef, useState } from 'react'
import type { TrackedFile } from '@/features/documents/types'
import type { DraftMention } from '@/lib/mentions/mention-text'

export interface ChatVisit {
  chatId: string | undefined
}

export interface HeldMessage {
  text: string
  mentions: DraftMention[]
  /** Answers to the agent's questions, not a new message. They are read anew once the files are there. */
  reply?: true
  withoutFiles?: true
  fileNames: string[]
  heldDuring: ChatVisit
}

export type TextToHold = Pick<HeldMessage, 'text' | 'mentions' | 'reply' | 'withoutFiles'>

export const isBeingRead = (file: Pick<TrackedFile, 'status'>): boolean =>
  file.status === 'uploading' || file.status === 'ingesting'

/** Whether a file of this name is one the agent can already open. */
export const useReadyFiles = (sessionFiles: readonly TrackedFile[]) =>
  useCallback(
    (name: string): boolean => sessionFiles.some((file) => file.fileName === name && file.status !== 'failed' && !isBeingRead(file)),
    [sessionFiles]
  )

export function usePerChat<T>(chatId: string | undefined): [T | null, (value: T | null) => void] {
  const [byChat, setByChat] = useState<Record<string, T>>({})
  const key = chatId ?? ''
  const setHere = useCallback(
    (value: T | null) =>
      setByChat((current) => {
        if (value !== null) return { ...current, [key]: value }
        if (!(key in current)) return current
        const { [key]: _released, ...rest } = current
        return rest
      }),
    [key]
  )
  return [byChat[key] ?? null, setHere]
}

export function useHeldMessage(chatId: string | undefined, sessionFiles: readonly TrackedFile[]) {
  const [held, setHeld] = usePerChat<HeldMessage>(chatId)
  const visit = useRef<ChatVisit>({ chatId })
  if (visit.current.chatId !== chatId) visit.current = { chatId }

  const holdForUpload = useCallback(
    (message: TextToHold) =>
      setHeld({
        ...message,
        fileNames: sessionFiles.filter(isBeingRead).map((file) => file.fileName),
        heldDuring: visit.current,
      }),
    [setHeld, sessionFiles]
  )
  const release = useCallback(() => setHeld(null), [setHeld])

  const listed = (name: string): boolean => sessionFiles.some((file) => file.fileName === name)
  const filesKnown = held !== null && (held.heldDuring === visit.current || held.fileNames.every(listed))

  const fileFailed = sessionFiles.some((file) => file.status === 'failed' && held?.fileNames.includes(file.fileName))

  return { held, holdForUpload, release, fileFailed, readyToSend: filesKnown && !sessionFiles.some(isBeingRead) }
}

export type HeldForUpload = ReturnType<typeof useHeldMessage>
