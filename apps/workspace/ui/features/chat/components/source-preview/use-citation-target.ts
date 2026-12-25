'use client'

import { citedFileName, resolveCitationTarget, type CitationRef, type CitationTarget } from '../../lib/citations'
import { useChatStore } from '../../store'
import { documentProjectId } from './citation-label'
import type { SourcePreviewIndex } from './source-preview-index'
import { useConversationId, useSourcePreviewIndex } from './use-source-preview-index'

export function useCitationTarget(
  { document, locus }: CitationRef,
  projectId?: string | null
): {
  target: CitationTarget
  previewIndex: SourcePreviewIndex | null
} {
  const chatProjectId = useChatStore((s) => s.projectId)
  const previewIndex = useSourcePreviewIndex(
    documentProjectId(document, projectId === undefined ? chatProjectId : projectId),
    useConversationId(),
    !document.url,
    citedFileName(document),
    document.storedDocumentId ?? null
  )
  const target = resolveCitationTarget(document, {
    locus,
    storedDocuments: previewIndex?.storedDocuments,
    baseCorpusFiles: previewIndex?.baseCorpusFiles,
  })
  return { target, previewIndex }
}
