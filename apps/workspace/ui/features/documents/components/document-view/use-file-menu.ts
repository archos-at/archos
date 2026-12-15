'use client'

import { Search } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useDocumentActionMenu, type DocumentActionMenu } from '../document-actions'
import { exportMenuFor } from '../review/review-export-menu'
import type { DocumentViewState } from './use-document-view-state'

/** The file's own actions, built once: ⋯ in the head shows them, and a right-click in the view ends with them. */
export function useFileMenu(state: DocumentViewState, roundEntries: readonly ActionMenuEntry[] = []): DocumentActionMenu {
  const t = useTranslations(filesCopy)
  const { file } = state
  const protocol = state.reviewEnabled ? exportMenuFor(state.review.annotations, file.id, state.protocolFiling, { inMenu: true }) : null
  const search: ActionMenuEntry[] = state.searchable
    ? [{ type: 'item', id: 'search', label: t('preview.view.search'), icon: Search, onSelect: state.askSearch, movesFocus: true, testId: 'document-view-search', attr: 'document-view-search' }]
    : []
  return useDocumentActionMenu({
    document: file,
    scope: state.scope,
    actions: ['download', 'downloadPdf', 'openNewTab', 'copyLink', 'rename', 'delete'],
    canManage: state.canManage,
    linkable: state.pageHref !== null,
    href: state.pageHref,
    extraEntries: [...search, ...(protocol ? [{ type: 'submenu' as const, id: 'protocol', menu: protocol }] : []), ...roundEntries],
    onRenamed: state.onRenamed,
    onDeleted: state.handleDeleted,
    downloads: state.actions,
  })
}
