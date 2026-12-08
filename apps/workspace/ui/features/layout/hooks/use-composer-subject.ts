import { useCallback, useEffect, useRef } from 'react'
import type { useFileUpload } from '@/features/documents'
import type { ResolvedSubjectIdentity } from '@/features/documents/components/composer-subject-bar'
import { useChatStore } from '@/features/chat/store'

type SessionFile = ReturnType<typeof useFileUpload>['sessionFiles'][number]

const uploadOrder = (file: SessionFile): readonly [string, string] => [file.uploadedAt ?? '', file.fileName]

const uploadedAfter = (file: SessionFile, other: SessionFile): boolean => {
  const [at, name] = uploadOrder(file)
  const [otherAt, otherName] = uploadOrder(other)
  return at === otherAt ? name > otherName : at > otherAt
}

export function newestReadyUpload(sessionFiles: readonly SessionFile[]): SessionFile | null {
  let newest: SessionFile | null = null
  for (const file of sessionFiles) {
    if (file.status !== 'success' && file.status !== 'ingesting') continue
    if (!newest || uploadedAfter(file, newest)) newest = file
  }
  return newest
}

export function useComposerSubject(sessionFiles: ReturnType<typeof useFileUpload>['sessionFiles']) {
  const boundSessionUploadRef = useRef<string | null>(null)
  const setComposerSubject = useChatStore((state) => state.setComposerSubject)

  useEffect(() => {
    const latest = newestReadyUpload(sessionFiles)
    if (!latest) {
      boundSessionUploadRef.current = null
      return
    }
    const id = latest.serverFileId ?? latest.id
    if (boundSessionUploadRef.current === id) return
    const current = useChatStore.getState().composerSubject
    if (current && current.resourceId !== boundSessionUploadRef.current) return
    boundSessionUploadRef.current = id
    setComposerSubject({
      resourceType: 'document',
      resourceId: id,
      title: latest.fileName,
      filename: latest.fileName,
      shelf: 'session',
    })
  }, [sessionFiles, setComposerSubject])

  const handleSubjectResolved = useCallback(
    ({ title, filename, shelf, versionId, versionState }: ResolvedSubjectIdentity) => {
      const current = useChatStore.getState().composerSubject
      if (!current) return
      setComposerSubject({
        ...current,
        ...(title ? { title } : {}),
        ...(filename ? { filename } : {}),
        ...(shelf ? { shelf } : {}),
        ...(versionId !== undefined ? { versionId } : {}),
        ...(versionState !== undefined ? { versionState } : {}),
      })
    },
    [setComposerSubject]
  )

  return { boundSessionUploadRef, handleSubjectResolved }
}
