'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { askAboutFile } from '@/features/documents/lib/ask-about-file'
import { fileItemFromStatus, type DocumentShelfPlace } from '@/features/documents/lib/document-question'
import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { pageForReader } from '@/lib/documents/text-file-name'
import type { DocumentHit } from '@/lib/search/search-wire'
import { documentHitActionEntries } from '../lib/hit-actions'
import { documentFolderHref, documentHitHref, documentLinkHref, documentReviewHitHref } from '../lib/search-hrefs'
import { useSearchReturn } from './use-search-return'

export async function currentRevisionId(documentId: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetcher(`/api/documents/${encodeURIComponent(documentId)}/status`)
    if (!response.ok) return null
    const body = (await response.json()) as {
      revision?: { newest?: { id?: unknown } | null; supersededBy?: { id?: unknown } | null } | null
    }
    const id = body.revision?.newest?.id ?? body.revision?.supersededBy?.id
    return typeof id === 'string' && id ? id : null
  } catch {
    return null
  }
}

function copyToClipboard(text: string, messages: { done: string; failed: string }): void {
  if (!navigator.clipboard) {
    toast.error(messages.failed)
    return
  }
  void navigator.clipboard.writeText(text).then(
    () => toast.success(messages.done),
    () => toast.error(messages.failed)
  )
}

export function documentShelfPlaceOf(hit: Pick<DocumentHit, 'shelf' | 'projectId'>): DocumentShelfPlace | null {
  if (hit.shelf !== 'project') return { projectId: null, shelf: hit.shelf }
  return hit.projectId ? { projectId: hit.projectId } : null
}

export function useDocumentHitActions(hit: DocumentHit): ActionMenuEntry[] {
  const t = useTranslations(searchCopy, 'hitActions')
  const router = useRouter()
  const from = useSearchReturn()
  return useMemo(() => {
    const name = hit.title ?? hit.name
    return documentHitActionEntries(
      hit,
      {
        open: t('open'),
        ask: t('ask'),
        openCurrent: t('openCurrent'),
        openPoints: t('openPoints'),
        showInFolder: t('showInFolder'),
        copyLink: t('copyLink'),
      },
      {
        onOpen: () => router.push(documentHitHref(hit, from)),
        onAsk: () => {
          const place = documentShelfPlaceOf(hit)
          if (!place) return
          const page = pageForReader(hit.filename, hit.passage?.page) ?? null
          askAboutFile({
            ...place,
            file: fileItemFromStatus({
              id: hit.id,
              filename: hit.filename,
              displayName: hit.name,
              contentType: hit.contentType,
              status: hit.status,
              createdAt: hit.uploadedAt,
              pageCount: hit.pageCount,
            }),
            ask: page !== null ? t('askAtPage', { page, name }) : undefined,
            navigate: (href) => router.push(href),
          })
        },
        onOpenCurrent: () => {
          void currentRevisionId(hit.id).then((current) => {
            if (!current) {
              toast.error(t('currentUnavailable'))
              return
            }
            router.push(documentHitHref({ id: current, shelf: hit.shelf, projectId: hit.projectId }, from))
          })
        },
        onOpenPoints: () => router.push(documentReviewHitHref(hit, from)),
        onShowInFolder: () => router.push(documentFolderHref(hit)),
        onCopyLink: () =>
          copyToClipboard(documentLinkHref(hit, window.location.origin), { done: t('linkCopied'), failed: t('linkCopyFailed') }),
      }
    )
  }, [hit, t, router, from])
}
