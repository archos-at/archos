'use client'

import { useEffect, useRef, useState } from 'react'
import { PERSONAL_SHELF_PATH } from '@/components/shell/rail-mode'
import { documentFilesHref, refreshShownDocument } from '@/features/documents/chat-card-parts'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import { useCardDecision } from './use-card-decision'
import {
  DraftFileError,
  fileConversationDraft,
  type DraftDestination,
  type DraftFileResponse,
} from '../lib/document-draft-filing'
import { fetchConversationDraft } from '../lib/document-draft-preview'

export type DraftFileOutcome = 'filed' | 'conflict' | 'failed'

export interface DraftFilingInput {
  title: string
  path: string
  version?: number
  filedDraftVersion?: number | null
  documentId?: string | null
  versionId?: string | null
  versionState?: DocumentVersionState | null
  messageId?: string
  cardKey: string
  decisionsMustPersist?: boolean
}

export interface DraftConflict {
  documentId: string
  displayName: string
}

export type ConfidentialSource = { kind: 'folder' | 'project'; name: string; project?: string } | { kind: 'connector' }

export interface ProjectChange {
  versionNumber: number | null
}

function errorDetails(error: unknown, status: number): Record<string, unknown> | null {
  if (!(error instanceof DraftFileError) || error.status !== status) return null
  const details = error.details
  return typeof details === 'object' && details !== null ? (details as Record<string, unknown>) : null
}

function conflictRow(error: unknown): DraftConflict | null {
  const details = errorDetails(error, 409)
  if (!details) return null
  const { reason, documentId, displayName } = details
  return reason === 'same-name' && typeof documentId === 'string' && typeof displayName === 'string'
    ? { documentId, displayName }
    : null
}

function isAlreadySubmitted(error: unknown): boolean {
  const reason = errorDetails(error, 409)?.reason
  return reason === 'already-submitted' || reason === 'in-review'
}

function projectChangeOf(error: unknown): ProjectChange | null {
  const details = errorDetails(error, 409)
  if (details?.reason === 'stale_draft') {
    const current = details.current as { versionNumber?: unknown } | undefined
    return { versionNumber: typeof current?.versionNumber === 'number' ? current.versionNumber : null }
  }
  if (details?.reason !== 'changed-in-project') return null
  return { versionNumber: typeof details.versionNumber === 'number' ? details.versionNumber : null }
}

export function confidentialSourcesIn(details: unknown): ConfidentialSource[] | null {
  const { reason, sources } = (details ?? {}) as { reason?: unknown; sources?: unknown }
  if (reason !== 'confidential-release' || !Array.isArray(sources)) return null
  return sources.filter(
    (source): source is ConfidentialSource =>
      typeof source === 'object' &&
      source !== null &&
      ((source as ConfidentialSource).kind === 'connector' || typeof (source as { name?: unknown }).name === 'string'),
  )
}

function isNotFileable(error: unknown): boolean {
  return errorDetails(error, 422)?.reason === 'not-fileable'
}

function confinementRefusal(error: unknown): string | null {
  return error instanceof DraftFileError && error.code === 'CONVERSATION_CONFINED' ? error.message : null
}

export function useDraftFiling({
  title,
  path,
  version,
  filedDraftVersion,
  documentId,
  versionId,
  versionState,
  messageId,
  cardKey,
  decisionsMustPersist,
}: DraftFilingInput) {
  const t = useTranslations(chatCopy)
  const tFiles = useTranslations(filesCopy)
  const projectId = useChatStore((s) => s.projectId)
  const conversationId = useChatStore((s) => s.currentConversation?.id ?? null)
  const { decision, decide, canDecide } = useCardDecision(messageId, cardKey, {
    mustPersist: decisionsMustPersist,
  })
  const [error, setError] = useState<string | null>(null)
  const [isFiling, setIsFiling] = useState(false)
  const [filedHere, setFiledHere] = useState(false)
  const [filedDoc, setFiledDoc] = useState<DraftFileResponse | null>(null)
  const [liveFiledVersion, setLiveFiledVersion] = useState<number | null>(null)
  const [projectChange, setProjectChange] = useState<ProjectChange | null>(null)
  const destination = useRef<DraftDestination | undefined>(undefined)
  const [filingGone, setFilingGone] = useState(false)
  const [conflict, setConflict] = useState<DraftConflict | null>(null)
  const [releaseSources, setReleaseSources] = useState<ConfidentialSource[] | null>(null)
  const [releaseRequest, setReleaseRequest] = useState(0)
  const lastForce = useRef(false)

  const filed = Boolean(documentId && versionId && versionState)
  const shownDocumentId = filedDoc?.documentId ?? documentId ?? null
  const filedAtVersion = filedDoc?.draftVersion ?? liveFiledVersion ?? filedDraftVersion ?? null
  const storedCardChanged =
    filed && version !== undefined && filedDraftVersion !== null && filedDraftVersion !== undefined
      ? version > filedDraftVersion
      : false
  const shownFiled = filed || filedDoc !== null
  const personal = !projectId
  const href = !shownDocumentId
    ? null
    : projectId
      ? documentFilesHref(projectId, shownDocumentId)
      : `${PERSONAL_SHELF_PATH}?doc=${encodeURIComponent(shownDocumentId)}`
  const filedDecision = decision === 'filed' && !filingGone
  const filedKnown = shownFiled || filedDecision
  const changedSinceFiling =
    shownFiled && version !== undefined && filedAtVersion !== null && version > filedAtVersion

  useEffect(() => {
    if (!storedCardChanged || filedDoc !== null || !conversationId) return
    let cancelled = false
    void fetchConversationDraft(conversationId, path).then(
      (draft) => {
        if (!cancelled && draft.filedAtVersion != null) setLiveFiledVersion(draft.filedAtVersion)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [storedCardChanged, filedDoc, conversationId, path])

  const failureMessage = (fileError: unknown): string => {
    if (isAlreadySubmitted(fileError)) return t('cards.documentDraft.fileSubmitted')
    if (isNotFileable(fileError)) return t('cards.fileDraft.notFileable')
    return confinementRefusal(fileError) ?? t('cards.documentDraft.fileError')
  }

  useEffect(() => {
    if (filed || filedDoc !== null || decision !== 'filed' || !conversationId) return
    let cancelled = false
    void fetchConversationDraft(conversationId, path).then(
      ({ filing }) => {
        if (cancelled) return
        if (filing) setFiledDoc(filing)
        else if (filing === null) setFilingGone(true)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [filed, filedDoc, decision, conversationId, path])

  const file = async (force: boolean, chosen?: DraftDestination): Promise<DraftFileOutcome> => {
    if (!conversationId || isFiling) return 'failed'
    if (chosen) destination.current = chosen
    lastForce.current = force
    const sent = destination.current
    if (sent?.release) destination.current = { ...sent, release: undefined }
    setError(null)
    setProjectChange(null)
    setReleaseSources(null)
    if (!force) setConflict(null)
    setIsFiling(true)
    setFiledHere(true)
    try {
      const result = await fileConversationDraft(conversationId, {
        path,
        title,
        force,
        destination: sent,
      })
      setFiledDoc(result)
      setConflict(null)
      decide('filed')
      void refreshShownDocument(result.documentId)
      return 'filed'
    } catch (fileError) {
      const row = conflictRow(fileError)
      if (row && !force) {
        setConflict(row)
        return 'conflict'
      }
      const confidential = confidentialSourcesIn(errorDetails(fileError, 409))
      if (confidential) {
        setReleaseSources(confidential)
        setReleaseRequest((request) => request + 1)
        return 'conflict'
      }
      const changed = projectChangeOf(fileError)
      if (changed) {
        setProjectChange(changed)
        return 'conflict'
      }
      setError(failureMessage(fileError))
      return 'failed'
    } finally {
      setIsFiling(false)
    }
  }

  const update = (): Promise<DraftFileOutcome> => file(false, {})
  const fileOverChanges = (): Promise<DraftFileOutcome> => file(false, { overChanges: true, overNewer: 'accept' })
  const fileAsOwn = (): Promise<DraftFileOutcome> => file(false, { as: 'own' })
  const release = (): Promise<DraftFileOutcome> => file(lastForce.current, { ...destination.current, release: true })
  const keepConfidential = (): void => setReleaseSources(null)

  const revised = filedDoc?.outcome === 'revised' && filedDoc.revisionOf ? filedDoc.revisionOf : null
  const folderName =
    filedDoc && filedDoc.folderName !== undefined ? (filedDoc.folderName ?? tFiles('folders.allFiles')) : null
  const personalLabel =
    filedDoc?.outcome === 'updated'
      ? t('cards.documentDraft.personal.updated')
      : filedDoc?.folderName
        ? t('cards.documentDraft.personal.filedIn', { folder: filedDoc.folderName })
        : t('cards.documentDraft.personal.filed')
  const stateLabel = changedSinceFiling
    ? t('cards.fileDraft.changedSinceFiling')
    : personal && filedKnown
      ? personalLabel
      : revised
      ? filedDoc?.versionNumber
        ? t('cards.fileDraft.revisedFiledNumbered', { name: revised.name, number: String(filedDoc.versionNumber) })
        : t('cards.fileDraft.revisedFiled', { name: revised.name })
      : filedDoc?.outcome === 'updated'
        ? t('cards.fileDraft.updated')
        : folderName && !filed
        ? t('cards.fileDraft.filedIn', { folder: folderName })
        : filedKnown
          ? t('cards.documentDraft.filed')
          : t('cards.documentDraft.draftState')

  return {
    projectId,
    personal,
    conversationId,
    canDecide,
    filed,
    filedKnown,
    shownFiled,
    shownDocumentId,
    folderName,
    href,
    canFile: !shownFiled && canDecide && Boolean(conversationId) && !filedDecision,
    canUpdate: changedSinceFiling && canDecide && Boolean(conversationId) && projectChange === null,
    changedSinceFiling,
    projectChange,
    releaseSources,
    releaseRequest,
    isFiling,
    filedHere,
    error,
    conflict,
    stateLabel,
    file,
    update,
    fileOverChanges,
    fileAsOwn,
    release,
    keepConfidential,
  }
}

export type DraftFiling = ReturnType<typeof useDraftFiling>
