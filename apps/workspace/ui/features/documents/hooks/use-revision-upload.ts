'use client'

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { localCalendarDay } from '@/lib/format'
import { OlderTitleBlockRefusal, uploadNextRevision, type RevisionsFetch } from '@/lib/documents/sheet-revisions-client'
import type { NextRevisionUploaded, OlderRevisionChoice, OlderTitleBlock } from '@/lib/documents/sheet-revisions-wire'
import type { RevisionUploadNote } from '../components/revisions/revision-uploaded-toast'

export const RECEIPT_MS = 8000

type Held = { file: File; older: OlderTitleBlock }

export function useRevisionUpload({
  documentId,
  reviewDueOn,
  onUploaded,
  run,
}: {
  documentId: string
  reviewDueOn: string | null
  onUploaded?: (uploaded: NextRevisionUploaded) => void
  run?: RevisionsFetch
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [held, setHeld] = useState<Held | null>(null)
  const [note, setNote] = useState<RevisionUploadNote | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!note || note.kind === 'uploading') return
    const timer = setTimeout(() => setNote(null), RECEIPT_MS)
    return () => clearTimeout(timer)
  }, [note])

  useEffect(() => {
    setHeld(null)
    setNote(null)
  }, [documentId])

  const send = useCallback(
    async (file: File, olderRevision: OlderRevisionChoice) => {
      setBusy(true)
      setNote({ kind: 'uploading' })
      try {
        const uploaded = await uploadNextRevision(documentId, file, olderRevision, run)
        setHeld(null)
        const number = uploaded.revision?.number ?? null
        setNote(
          number === null
            ? null
            : uploaded.unchanged
              ? { kind: 'unchanged', number }
              : {
                  kind: 'uploaded',
                  number,
                  day: localCalendarDay(new Date(uploaded.revision?.uploadedAt ?? Date.now())),
                  reviewDueOn,
                  ...(uploaded.staleDraft ? { staleDraft: uploaded.staleDraft.versionNumber } : {}),
                }
        )
        onUploaded?.(uploaded)
      } catch (error) {
        if (error instanceof OlderTitleBlockRefusal) {
          setHeld({ file, older: error.older })
          setNote(null)
        } else {
          setHeld(null)
          setNote({ kind: 'failed' })
        }
      } finally {
        setBusy(false)
      }
    },
    [documentId, reviewDueOn, onUploaded, run]
  )

  const upload = useCallback((file: File) => send(file, 'warn'), [send])
  const uploadAnyway = useCallback(() => (held ? send(held.file, 'accept') : Promise.resolve()), [held, send])
  const cancel = useCallback(() => setHeld(null), [])
  const pick = useCallback(() => inputRef.current?.click(), [])
  const onFileChosen = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void upload(file)
    },
    [upload]
  )

  return {
    /** Spread on a hidden `<input type="file">`; `pick` opens it. */
    input: { ref: inputRef, type: 'file' as const, hidden: true, onChange: onFileChosen },
    pick,
    upload,
    /** The title block the held file reads, older than the current revision's: the warning shows it. */
    older: held?.older ?? null,
    uploadAnyway,
    cancel,
    busy,
    note,
  }
}
