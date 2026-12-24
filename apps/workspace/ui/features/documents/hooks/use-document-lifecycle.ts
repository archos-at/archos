'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import {
  DocumentLifecycleError,
  documentLifecycleClient,
  type CurrentnessConsent,
  type DocumentLifecycleClient,
} from '@/lib/documents/lifecycle-client'
import type {
  DocumentLifecycle,
  DocumentVersionListResponse,
  DocumentVersionView,
} from '@/lib/documents/lifecycle-types'
import {
  lifecycleRequestFor,
  type DocumentLifecycleAction,
  type DocumentLifecycleGesture,
} from '../lib/document-lifecycle'
import type { ReviewerOption } from '../components/document-review-controls'
import { openPageRefreshed, typedTextSaved } from '../pages/lib/open-pages'

function refusalReason(error: DocumentLifecycleError): string | null {
  const details = error.details
  if (error.status !== 409 || typeof details !== 'object' || details === null) return null
  const reason = (details as { reason?: unknown }).reason
  return typeof reason === 'string' ? reason : null
}

function staleCurrentNumber(error: DocumentLifecycleError): number | null {
  const current = (error.details as { current?: { versionNumber?: unknown; number?: unknown } }).current
  const number = current?.versionNumber ?? current?.number
  return typeof number === 'number' ? number : null
}

export function newestVersion(versions: readonly DocumentVersionView[]): DocumentVersionView | null {
  return versions.reduce<DocumentVersionView | null>(
    (newest, version) =>
      newest === null || version.versionNumber > newest.versionNumber ? version : newest,
    null,
  )
}

const OPTIMISTIC_STATE: Record<
  Exclude<DocumentLifecycleAction, 'archive'>,
  DocumentVersionView['state']
> = {
  submit: 'in_review',
  withdraw: 'draft',
  approve: 'published',
  request_changes: 'changes_requested',
  reject: 'rejected',
  discard: 'discarded',
  file: 'published',
}

export interface DocumentLifecycleSummary {
  documentId: string
  state: DocumentVersionView['state']
  versionCount: number
  lifecycle: DocumentLifecycle
}

export interface ActOptions {
  comment?: string
  reviewerUserIds?: readonly string[]
  orderMessage?: string
  dueAt?: string
  consent?: CurrentnessConsent
}

export interface UseDocumentLifecycleOptions {
  documentId: string
  /** The bytes on the shelf: other ones mean a version came, and the list is read again. */
  contentHash?: string | null
  enabled?: boolean
  withReviewers?: boolean
  client?: DocumentLifecycleClient
  onChanged?: (summary: DocumentLifecycleSummary) => void
}

export interface DocumentLifecyclePosition {
  listing: DocumentVersionListResponse | null
  loading: boolean
  failed: boolean
  pending: DocumentLifecycleGesture | null
  reviewers: readonly ReviewerOption[]
  act: (gesture: DocumentLifecycleGesture, options?: ActOptions) => Promise<void>
  restore: (versionId: string) => Promise<void>
}

export function useDocumentLifecycle({
  documentId,
  contentHash = null,
  enabled = true,
  withReviewers = false,
  client = documentLifecycleClient,
  onChanged,
}: UseDocumentLifecycleOptions): DocumentLifecyclePosition {
  const t = useTranslations(filesCopy)
  const [listing, setListing] = useState<DocumentVersionListResponse | null>(null)
  const [loading, setLoading] = useState(enabled)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<DocumentLifecycleGesture | null>(null)
  const [reviewers, setReviewers] = useState<readonly ReviewerOption[]>([])

  const currentId = useRef(documentId)
  currentId.current = documentId

  const load = useCallback(async () => {
    const id = documentId
    setLoading(true)
    try {
      const next = await client.listVersions(id)
      if (currentId.current !== id) return
      setListing(next)
      setFailed(false)
    } catch {
      if (currentId.current !== id) return
      setFailed(true)
    } finally {
      if (currentId.current === id) setLoading(false)
    }
  }, [client, documentId])

  useEffect(() => {
    setListing(null)
    setFailed(false)
    if (!enabled) {
      setLoading(false)
      return
    }
    void load()
  }, [enabled, load])

  const listedFor = useRef({ documentId, contentHash })
  useEffect(() => {
    const before = listedFor.current
    listedFor.current = { documentId, contentHash }
    const versionCame = before.documentId === documentId && before.contentHash !== null && before.contentHash !== contentHash
    if (enabled && versionCame) void load()
  }, [enabled, documentId, contentHash, load])

  useEffect(() => {
    setReviewers([])
    if (!enabled || !withReviewers) return
    let live = true
    void fetch(`/api/documents/${encodeURIComponent(documentId)}/versions/reviewers`)
      .then((response) => (response.ok ? response.json() : { candidates: [] }))
      .then((body: { candidates?: ReviewerOption[] }) => {
        if (live) setReviewers(body.candidates ?? [])
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [documentId, enabled, withReviewers])

  const announce = useCallback(
    (next: DocumentVersionListResponse) => {
      const newest = newestVersion(next.versions)
      if (!newest) return
      onChanged?.({
        documentId,
        state: newest.state,
        versionCount: next.versions.length,
        lifecycle: next.lifecycle,
      })
    },
    [documentId, onChanged],
  )

  const act = useCallback(
    async (gesture: DocumentLifecycleGesture, options: ActOptions = {}) => {
      const { comment, reviewerUserIds, orderMessage, dueAt, consent } = options
      if (!listing) return
      const version = newestVersion(listing.versions)
      if (!version) return
      const previous = listing
      const { action, delegateRevision } = lifecycleRequestFor(gesture)

      setListing(
        action === 'archive'
          ? { ...listing, lifecycle: 'archived' }
          : {
              ...listing,
              versions: listing.versions.map((row) =>
                row.id === version.id ? { ...row, state: OPTIMISTIC_STATE[action] } : row,
              ),
            },
      )
      setPending(gesture)

      try {
        if (action === 'archive') {
          await client.archive(documentId)
        } else {
          if (action === 'submit') await typedTextSaved(documentId)
          await runVersionOp(client, action, documentId, version.id, {
            comment,
            delegateRevision,
            reviewerUserIds,
            orderMessage,
            dueAt,
            consent,
            ifMatch: version.contentHash ?? undefined,
          })
        }
        void openPageRefreshed(documentId)
        const next = await client.listVersions(documentId)
        if (currentId.current !== documentId) return
        setListing(next)
        announce(next)
      } catch (error) {
        if (currentId.current === documentId) setListing(previous)
        const reason = error instanceof DocumentLifecycleError ? refusalReason(error) : null
        if (reason === 'held') {
          toast.error(t('lifecycle.errors.held'))
        } else if (reason === 'stale_draft' && error instanceof DocumentLifecycleError) {
          const current = staleCurrentNumber(error) ?? 0
          toast.warning(t('lifecycle.stale.message', { current }), {
            duration: Infinity,
            action: {
              label: t('lifecycle.stale.accept'),
              onClick: () => void actRef.current(gesture, { ...options, consent: { ...consent, overNewer: 'accept' } }),
            },
          })
        } else if (reason === 'older_title_block') {
          toast.warning(t('lifecycle.stale.olderTitleBlock'), {
            duration: Infinity,
            action: {
              label: t('lifecycle.stale.acceptOlder'),
              onClick: () => void actRef.current(gesture, { ...options, consent: { ...consent, overOlder: 'accept' } }),
            },
          })
        } else if (reason === 'in-review') {
          toast.error(t('lifecycle.errors.inReview'))
        } else if (error instanceof DocumentLifecycleError && error.status === 409) {
          toast.error(t('lifecycle.errors.conflict'))
          await load()
        } else if (error instanceof DocumentLifecycleError && error.code === 'CONVERSATION_CONFINED') {
          toast.error(error.message)
        } else {
          toast.error(t('lifecycle.errors.actionFailed'))
        }
      } finally {
        setPending(null)
      }
    },
    [announce, client, documentId, listing, load, t],
  )

  const actRef = useRef(act)
  actRef.current = act

  const restore = useCallback(
    async (versionId: string) => {
      try {
        await typedTextSaved(documentId)
        await client.restore(documentId, versionId)
        void openPageRefreshed(documentId)
        const next = await client.listVersions(documentId)
        if (currentId.current !== documentId) return
        setListing(next)
        announce(next)
      } catch (error) {
        const open = error instanceof DocumentLifecycleError ? (error.details as { versionNumber?: unknown } | null) : null
        if (error instanceof DocumentLifecycleError && refusalReason(error) === 'open-draft' && typeof open?.versionNumber === 'number') {
          toast.error(t('lifecycle.errors.openDraft', { number: open.versionNumber }))
        } else if (error instanceof DocumentLifecycleError && refusalReason(error) === 'in-review') {
          toast.error(t('lifecycle.errors.inReview'))
        } else {
          toast.error(t('lifecycle.errors.actionFailed'))
        }
      }
    },
    [announce, client, documentId, t],
  )

  return { listing, loading, failed, pending, reviewers, act, restore }
}

async function runVersionOp(
  client: DocumentLifecycleClient,
  action: Exclude<DocumentLifecycleAction, 'archive'>,
  documentId: string,
  versionId: string,
  {
    comment,
    delegateRevision = false,
    reviewerUserIds,
    orderMessage,
    dueAt,
    consent,
    ifMatch,
  }: ActOptions & { delegateRevision?: boolean; ifMatch?: string },
): Promise<void> {
  const calls: Record<typeof action, () => Promise<DocumentVersionView>> = {
    submit: () => client.submit(documentId, versionId, reviewerUserIds, { orderMessage, dueAt }),
    withdraw: () => client.withdraw(documentId, versionId),
    approve: () => (consent ? client.approve(documentId, versionId, comment, ifMatch, consent) : client.approve(documentId, versionId, comment, ifMatch)),
    request_changes: () =>
      delegateRevision
        ? client.requestChanges(documentId, versionId, comment ?? '', true, ifMatch)
        : client.requestChanges(documentId, versionId, comment ?? '', undefined, ifMatch),
    reject: () => client.reject(documentId, versionId, comment ?? '', ifMatch),
    discard: () => client.discard(documentId, versionId, ifMatch),
    file: () => (consent ? client.file(documentId, versionId, ifMatch, consent) : client.file(documentId, versionId, ifMatch)),
  }
  await calls[action]()
}
