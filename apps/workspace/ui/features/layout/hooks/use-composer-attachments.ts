import { useCallback, useEffect, type ClipboardEvent } from 'react'
import { useChatStore } from '@/features/chat/store'
import type { OpenQuestions } from '@/features/chat/agent-questions'
import type { useFileUpload } from '@/features/documents'
import { photoIntake, prepareSitePhotos } from '@/features/documents/lib/site-photo'
import { useAppConfig } from '@/shared/context'
import { filesMeant } from '@/shared/utils/clipboard-files'
import { useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { researchCopy } from '@/i18n/namespaces/research'
import type { AttachSource } from '../components/ComposerAttach'
import type { SetComposerNote } from '../components/input-area/composer-types'
import { useChatDropTarget } from '../components/chat-drop-zone'
import { useLayoutStore } from '../store'
import { selectKnowledgeLayerOpen } from '../source-catalog'
import { composerDropRefusal } from '../lib/composer-drop-refusal'

interface ComposerAttachmentsInput {
  isAuthenticated: boolean
  cannotContribute: boolean
  isBusy: boolean
  isResponseMode: boolean
  awaitsApproval: boolean
  questions: OpenQuestions | null
  upload: ReturnType<typeof useFileUpload>
  setComposerNote: SetComposerNote
}

export function useComposerAttachments({
  isAuthenticated,
  cannotContribute,
  isBusy,
  isResponseMode,
  awaitsApproval,
  questions,
  upload,
  setComposerNote,
}: ComposerAttachmentsInput) {
  const { uploadFiles, sessionFiles, isUploading } = upload
  const answersWithFile = questions?.asked.takesFile === true
  const refusesFiles = isBusy && !answersWithFile
  const addToAnswer = answersWithFile ? questions.addFiles : null
  const t = useTranslations(researchCopy)
  const { fileUpload: fileUploadConfig } = useAppConfig()
  const photos = photoIntake(fileUploadConfig)
  const tCapture = useTranslations(captureCopy)
  const ensureSession = useChatStore((state) => state.ensureSession)
  const ensureConversationExists = useChatStore((state) => state._ensureConversationExists)
  const isStreaming = useChatStore((s) => s.isStreaming)
  const knowledgeLayerAvailable = useLayoutStore(selectKnowledgeLayerOpen)

  const handleFilesSelected = useCallback(
    async (selected: File[], source: AttachSource = 'picker') => {
      if (selected.length === 0 || cannotContribute || refusesFiles) return
      if (isUploading) return setComposerNote({ text: t('inputArea.dropRefusedUploading'), tone: 'info' })

      const { files, unconvertibleHeic } = await prepareSitePhotos(selected, {
        source,
        prefix: tCapture('photos.fileNamePrefix'),
        taken: sessionFiles.map((file) => file.fileName),
        imagesAccepted: photos.available,
      })
      if (unconvertibleHeic.length > 0) {
        setComposerNote({
          text: tCapture('photos.heicUnconvertible', { name: unconvertibleHeic.join(', ') }),
          tone: 'error',
        })
      }
      if (files.length === 0) return

      addToAnswer?.(files.map((file) => file.name))
      const sessionId = ensureSession()
      if (!sessionId) {
        console.error('Failed to create session for upload')
        return
      }

      await ensureConversationExists()
      await uploadFiles(files, { collectionOverride: sessionId })
    },
    [
      ensureSession,
      ensureConversationExists,
      uploadFiles,
      cannotContribute,
      isUploading,
      refusesFiles,
      addToAnswer,
      sessionFiles,
      photos.available,
      tCapture,
      setComposerNote,
      t,
    ]
  )

  const filesToAttach = useChatStore((state) => state.filesToAttach)
  const attachFiles = useChatStore((state) => state.attachFiles)
  const setFilesOnTheirWay = useChatStore((state) => state.setFilesOnTheirWay)
  const canAttach = isAuthenticated && !cannotContribute && !isUploading && !refusesFiles
  useEffect(() => {
    if (filesToAttach.length === 0 || !canAttach) return
    attachFiles([])
    setFilesOnTheirWay(true)
    void handleFilesSelected([...filesToAttach]).finally(() => setFilesOnTheirWay(false))
  }, [filesToAttach, canAttach, attachFiles, setFilesOnTheirWay, handleFilesSelected])

  const attachDropped = useCallback(
    (files: File[]) => void handleFilesSelected(files),
    [handleFilesSelected]
  )
  const dropRefusal = composerDropRefusal({
    canContribute: !cannotContribute,
    isStreaming,
    awaitsAnswer: isResponseMode && !answersWithFile,
    awaitsApproval,
    isUploading,
    knowledgeLayerAvailable,
  })
  const attachRefusal = dropRefusal ? t(`inputArea.${dropRefusal}`) : null
  useChatDropTarget(isAuthenticated ? { attach: attachDropped, refusal: attachRefusal } : null)

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = filesMeant(e.clipboardData)
      if (files.length === 0) return
      e.preventDefault()
      void handleFilesSelected(files)
    },
    [handleFilesSelected]
  )

  const attachedFilesCount = sessionFiles.filter(
    (f) =>
      f.status === 'uploading' ||
      f.status === 'ingesting' ||
      f.status === 'success' ||
      f.status === 'held' ||
      f.status === 'stored'
  ).length

  return { photos, tCapture, handleFilesSelected, handlePaste, attachedFilesCount, attachRefusal }
}
