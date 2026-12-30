'use client'

import { useMemo, useState } from 'react'
import { FileDown, Search } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useStableCallback } from '@/hooks/use-stable-callback'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import { hrefOfDocument } from '../../pages/lib/page-place'
import { useDocumentActionMenu, type DocumentActionKind, type DocumentActionMenu, type PageMenuHost } from '../document-actions'
import { exportMenuFor } from '../review/review-export-menu'
import { downloadDrawingsPdf, hasPrintableDrawings } from '../../plan-drawings/drawings-pdf'
import type { DocumentViewState } from './use-document-view-state'

const ONLY_DUPLICATE: readonly DocumentActionKind[] = ['duplicate']
const ARRANGE_FILE: readonly DocumentActionKind[] = ['move', 'duplicate']
const ARRANGE_PAGE: readonly DocumentActionKind[] = ['move', 'moveIntoPage', 'takeOutOfPage', 'duplicate']

/** The file's own actions, built once: ⋯ in the head shows them, and a right-click in the view ends with them. */
export function useFileMenu(state: DocumentViewState, roundEntries: readonly ActionMenuEntry[] = []): DocumentActionMenu {
  const t = useTranslations(filesCopy)
  const { folderShelf, opensAsPage } = state
  const file = opensAsPage ? { ...state.file, authoredBy: 'user' as const } : state.file
  const openMade = useStableCallback((page: PageView) => state.openLinked(hrefOfDocument(page, page.id)))
  const onArranged = useStableCallback((documentId: string, facts: PageShelfFacts) => state.onArranged?.(documentId, facts))
  const pages = useMemo((): PageMenuHost | undefined => (folderShelf && opensAsPage ? { shelf: folderShelf, openMade, onArranged } : undefined), [folderShelf, opensAsPage, openMade, onArranged])
  const pageKinds = state.file.pageFacts === undefined ? ONLY_DUPLICATE : ARRANGE_PAGE
  const arrange = opensAsPage ? (pages ? pageKinds : []) : ARRANGE_FILE
  const protocol = state.reviewEnabled ? exportMenuFor(state.review.annotations, file.id, state.protocolFiling, { inMenu: true }) : null
  const search: ActionMenuEntry[] = state.searchable
    ? [{ type: 'item', id: 'search', label: t('preview.view.search'), icon: Search, onSelect: state.askSearch, movesFocus: true, testId: 'document-view-search', attr: 'document-view-search' }]
    : []
  const [isPrinting, setIsPrinting] = useState(false)
  const print = async (): Promise<void> => {
    setIsPrinting(true)
    await downloadDrawingsPdf(state.drawings, state.actions.name, t)
    setIsPrinting(false)
  }
  const drawings: ActionMenuEntry[] = hasPrintableDrawings(state.drawings)
    ? [{ type: 'item', id: 'drawingsPdf', label: t('preview.drawings.pdf'), icon: FileDown, disabled: isPrinting, onSelect: () => void print(), testId: 'plan-drawings-pdf', attr: 'plan-drawings-pdf' }]
    : []
  return useDocumentActionMenu({
    document: file,
    scope: state.scope,
    actions: ['download', 'downloadPdf', 'print', 'openNewTab', 'copyLink', 'rename', ...arrange, 'delete'],
    pages,
    shelf: folderShelf ?? undefined,
    onCopy: state.onCopy,
    canManage: state.canManage,
    linkable: state.pageHref !== null,
    href: state.pageHref,
    downloadEntries: drawings,
    extraEntries: [...search, ...(protocol ? [{ type: 'submenu' as const, id: 'protocol', menu: protocol }] : []), ...roundEntries],
    onRenamed: state.onRenamed,
    onDeleted: state.handleDeleted,
    onMoved: state.onMoved,
    downloads: state.actions,
  })
}
