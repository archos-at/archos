'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { readDocumentText, type DocumentText } from '@/lib/documents/text-client'
import { documentFileUrl, documentVersionFileUrl } from '@/lib/documents/urls'
import { openAtLocus, type CitationLocus, type CitationRef } from '../../lib/citations'
import { showCitedInView } from '../../cited-in-view'
import { loadCitedVersionStanding } from '../../hooks/use-cited-version'
import { citedVersionOf } from '../../lib/citations/cited-version'
import {
  RENDITION_PENDING_NOTICE_MS,
  asDownloadTarget,
  isImageTarget,
  isRenditionTarget,
  isRenditionUnavailable,
  isTextTarget,
  type DocumentTarget,
} from './document-target'
import { useCitationDownload } from './use-citation-download'
import { CitationDocumentDialog } from './citation-document-dialog'
import { CitationTextDialog } from './citation-text-dialog'

export type PreviewOutcome = 'opened' | 'inView' | 'downloaded' | 'failed' | 'superseded'

const readBaseText = async (fileName: string): Promise<DocumentText> => {
  const response = await fetch(`/api/knowledge-base/documents/${encodeURIComponent(fileName)}`)
  if (!response.ok) throw new Error(`base document text ${response.status}`)
  return { text: await response.text(), truncated: false }
}

export const useDocumentPreview = (target: DocumentTarget, citation?: CitationRef) => {
  const t = useTranslations(chatCopy)
  const [isOpen, setIsOpen] = useState(false)
  const [isResolving, setIsResolving] = useState(false)
  const [src, setSrc] = useState<string | null>(null)
  const [text, setText] = useState<DocumentText | null>(null)
  const [activeLocus, setActiveLocus] = useState<CitationLocus | undefined>(() =>
    citation ? openAtLocus(citation.document, citation.locus) : undefined
  )

  useEffect(() => {
    if (citation?.locus) setActiveLocus(openAtLocus(citation.document, citation.locus))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citation?.locus?.key])

  const generation = useDocumentsGeneration()
  const isImage = isImageTarget(target)
  const rendition = isRenditionTarget(target)
  const isTextual = isTextTarget(target)
  const { download } = useCitationDownload(asDownloadTarget(target))

  const openText = async (): Promise<PreviewOutcome> => {
    setIsResolving(true)
    try {
      setText(target.document.type === 'base' ? await readBaseText(target.document.fileName) : await readDocumentText(target.document.id))
      setIsOpen(true)
      return 'opened'
    } catch {
      toast.error(t('sourcePreview.loadFailed'))
      return 'failed'
    } finally {
      setIsResolving(false)
    }
  }

  const openPreview = async (locus?: CitationLocus): Promise<PreviewOutcome> => {
    const shown = locus && citation ? openAtLocus(citation.document, locus) : (locus ?? activeLocus)
    if (locus) setActiveLocus(shown)
    if (target.document.type === 'base') {
      if (isTextual) return openText()
      setIsOpen(true)
      return 'opened'
    }
    setIsResolving(true)
    const cited = citation && !rendition && !isTextual ? citedVersionOf(citation, shown ?? citation.locus) : null
    const pinned =
      cited && cited.documentId === target.document.id
        ? (await loadCitedVersionStanding(cited, generation, target.document.contentType)).openVersionId
        : null
    if (pinned) {
      setSrc(documentVersionFileUrl(target.document.id, pinned))
      setIsOpen(true)
      setIsResolving(false)
      return 'opened'
    }
    if (target.document.shelf !== 'session') {
      const regions = shown?.regions
      const inView = await showCitedInView({
        documentId: target.document.id,
        documentName: target.document.filename,
        contentType: target.document.contentType,
        page: shown?.page ?? target.page,
        passage: regions?.length ? null : (shown?.snippet ?? target.snippet),
        regions,
        tint: citation?.document.tint,
      })
      if (inView.outcome === 'shown' || inView.outcome === 'superseded') {
        setIsResolving(false)
        return inView.outcome === 'shown' ? 'inView' : 'superseded'
      }
    }
    if (isTextual) return openText()
    let pendingToast: string | number | undefined
    const pendingTimer = rendition
      ? setTimeout(() => {
          pendingToast = toast.loading(t('sourcePreview.renditionPending'))
        }, RENDITION_PENDING_NOTICE_MS)
      : undefined
    try {
      const res = await fetch(`/api/documents/${target.document.id}/preview`)
      if (rendition && isRenditionUnavailable(res.status)) {
        clearTimeout(pendingTimer)
        if (pendingToast !== undefined) toast.dismiss(pendingToast)
        await download()
        return 'downloaded'
      }
      const data = res.ok ? await res.json() : null
      if (data?.url) {
        setSrc(isImage ? data.url : documentFileUrl(target.document.id))
        setIsOpen(true)
        return 'opened'
      }
      toast.error(t('sourcePreview.loadFailed'))
      return 'failed'
    } catch {
      toast.error(t('sourcePreview.loadFailed'))
      return 'failed'
    } finally {
      clearTimeout(pendingTimer)
      if (pendingToast !== undefined) toast.dismiss(pendingToast)
      setIsResolving(false)
    }
  }
  const dialog = isTextual ? (
    <WhileOpen value={isOpen && text}>
      {(shown, open) => (
        <CitationTextDialog
          open={open}
          target={target}
          citation={citation}
          activeLocus={activeLocus}
          text={shown}
          onClose={() => {
            setIsOpen(false)
            setText(null)
          }}
        />
      )}
    </WhileOpen>
  ) : (
    <CitationDocumentDialog
      target={target}
      citation={citation}
      activeLocus={activeLocus}
      onSelectLocus={setActiveLocus}
      src={src ?? undefined}
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open)
        if (!open) setSrc(null)
      }}
    />
  )

  return { isResolving, openPreview, dialog, isOpen, setIsOpen }
}
