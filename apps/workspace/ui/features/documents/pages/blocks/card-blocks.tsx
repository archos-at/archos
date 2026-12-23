'use client'

import { useState, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { FileText } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import { PageIcon } from '../components/page-icon'
import { useLoaded } from '../hooks/use-loaded'
import { documentIdIn } from '../lib/page-elements'
import { BLOCK_ROW, BLOCK_SHEET, SELECTED_BLOCK } from './block-frame'
import { useDocumentIcon, useDocumentTitle, usePageSurroundings } from './page-context'

function useOpen(href: string) {
  const { openDocument } = usePageSurroundings()
  return (event: React.MouseEvent): void => {
    if (!isPlainClick(event)) return
    event.preventDefault()
    openDocument(href)
  }
}

export function PageCardBlock({ node, selected, editor }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { titles, known } = usePageSurroundings()
  const href = String(node.attrs.href)
  const title = useDocumentTitle(href, String(node.attrs.label)) || t('untitled')
  const icon = useDocumentIcon(href)
  const gone = known && !titles.has(documentIdIn(href) ?? '')
  const open = useOpen(href)
  return (
    <NodeViewWrapper className={cn('rounded-control my-0.5', SELECTED_BLOCK)} data-selected={selected && editor.isEditable} data-testid="page-card" contentEditable={false}>
      <a href={href} onClick={open} draggable={false} className={BLOCK_ROW} data-attr="page-card-open">
        <PageIcon icon={icon} />
        <span className="decoration-border min-w-0 flex-1 truncate font-medium underline underline-offset-4">{title}</span>
        {gone && <span className="text-muted-foreground text-xs">{t('card.gone')}</span>}
      </a>
    </NodeViewWrapper>
  )
}

async function cardPicture(documentId: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/thumbnail`, { signal })
  if (!response.ok) return null
  const { url } = (await response.json()) as { url?: string | null }
  return url ?? null
}

export function FileCardBlock({ node, selected, editor }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { titles, known } = usePageSurroundings()
  const href = String(node.attrs.href)
  const id = documentIdIn(href) ?? ''
  const title = useDocumentTitle(href, String(node.attrs.label)) || t('card.file')
  const gone = known && !titles.has(id)
  const open = useOpen(href)
  const { value: picture } = useLoaded(id !== '' && !gone ? id : null, (signal) => cardPicture(id, signal))
  const [missing, setMissing] = useState<string | null>(null)
  return (
    <NodeViewWrapper
      className={cn('my-2', BLOCK_SHEET, SELECTED_BLOCK, 'overflow-hidden shadow-xs')}
      data-selected={selected && editor.isEditable}
      data-testid="page-file-card"
      contentEditable={false}
    >
      <a href={href} onClick={open} draggable={false} data-focus-inset="" className="hover:bg-hover flex items-stretch" data-attr="page-file-open">
        <span className="bg-desk border-base flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden border-r">
          {picture && picture !== missing ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picture} alt="" className="size-full object-cover object-top" onError={() => setMissing(picture)} />
          ) : (
            <FileText className="text-muted-foreground size-6" aria-hidden />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-4">
          <span className="line-clamp-2 text-sm font-medium">{title}</span>
          <span className="text-muted-foreground text-xs">{t(gone ? 'card.gone' : 'card.file')}</span>
        </span>
      </a>
    </NodeViewWrapper>
  )
}
