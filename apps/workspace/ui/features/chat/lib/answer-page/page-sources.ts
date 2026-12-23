import type { ListItem, PhrasingContent } from 'mdast'
import { conversationHref, hrefAtPassage, hrefOfDocument } from '@/features/documents/pages/lib/page-place'
import { writeMarkdown } from '@/features/documents/pages/lib/page-syntax'
import type { Shelf } from '@/lib/source-kinds'
import { listedSources, sourceLabel, sourceTitle } from '@/shared/citation-sources'
import { documentProjectId } from '../../components/source-preview/citation-label'
import { loadSourcePreviewIndex, type SourcePreviewIndex } from '../../components/source-preview/source-preview-index'
import type { AnswerSourceLabels } from '../answer-markdown'
import { CITATION_PARAM, citedFileName, encodeCitationLink, isHttpUrl, openAtLocus, resolveCitationTarget, type CitationRef, type CitedDocument } from '../citations'

export interface AnswerPlace {
  /** Null while the server does not hold the chat yet, so no link can lead there. */
  conversationId: string | null
  projectId: string | null
}

const NOTHING_STORED: SourcePreviewIndex = { storedDocuments: [], baseCorpusFiles: [] }

const IN_THE_CHAT_ONLY: ReadonlySet<Shelf> = new Set<Shelf>(['session', 'base'])

function inChat(ref: CitationRef, { conversationId, projectId }: AnswerPlace): string | null {
  return conversationId ? `${conversationHref(conversationId, projectId)}&${CITATION_PARAM}=${encodeCitationLink(ref)}` : null
}

/** Where a source of an answer opens from a page: the web address, the stored document at the cited passage, else the citation in the chat. */
export async function hrefOfSource(ref: CitationRef, place: AnswerPlace): Promise<string | null> {
  const { document, locus } = ref
  if (document.url && isHttpUrl(document.url)) return document.url
  const { storedDocumentId, shelf } = document
  const projectId = documentProjectId(document, place.projectId)
  if (shelf === 'personal' && storedDocumentId) {
    const cited = openAtLocus(document, locus)
    return hrefAtPassage(hrefOfDocument({ scope: shelf, projectId: null }, storedDocumentId), { page: cited?.page, highlight: cited?.snippet })
  }
  const index = await loadSourcePreviewIndex(projectId, place.conversationId, { fileName: citedFileName(document), storedDocumentId: storedDocumentId ?? null }).catch(() => NOTHING_STORED)
  const target = resolveCitationTarget(document, { ...index, locus })
  if ('url' in target) return target.url
  if ((target.kind === 'document' || target.kind === 'download') && target.document.type === 'stored') {
    const { id } = target.document
    const lies = index.storedDocuments.find((stored) => stored.id === id)?.shelf ?? 'project'
    if (!IN_THE_CHAT_ONLY.has(lies)) {
      const passage = target.kind === 'document' ? { page: target.page, highlight: target.snippet } : {}
      return hrefAtPassage(hrefOfDocument({ scope: lies, projectId: lies === 'project' ? projectId : null }, id), passage)
    }
  }
  const published = document.line?.public_url
  return published && isHttpUrl(published) ? published : inChat(ref, place)
}

/** The sources of an answer as a list, each one a link where one can lead there. */
export async function sourcesText(documents: CitedDocument[], place: AnswerPlace, labels: Omit<AnswerSourceLabels, 'heading'>): Promise<string> {
  const sources = listedSources(documents)
  if (sources.length === 0) return ''
  const items = await Promise.all(
    sources.map(async ({ ref, number }): Promise<ListItem> => {
      const label = sourceLabel(ref, labels)
      const title = sourceTitle(ref.document, labels.untitled)
      const named = label.startsWith(title) ? title : label
      const href = await hrefOfSource(ref, place)
      const words: PhrasingContent[] = [
        ...(number === undefined ? [] : [{ type: 'text' as const, value: `[${number}] ` }]),
        href ? { type: 'link', url: href, children: [{ type: 'text', value: named }] } : { type: 'text', value: named },
        ...(label === named ? [] : [{ type: 'text' as const, value: label.slice(named.length) }]),
      ]
      return { type: 'listItem', spread: false, children: [{ type: 'paragraph', children: words }] }
    })
  )
  return writeMarkdown({ type: 'list', ordered: false, spread: false, children: items })
}
