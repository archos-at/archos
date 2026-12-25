import { useShallow } from 'zustand/react/shallow'

import { documentTitle } from '@/lib/documents/display-name'
import { isPage } from '@/lib/pages/page-document'
import type { SearchShelf } from '@/lib/search/search-wire'
import { useFilePreviewStore } from './stores/file-preview-store'

export interface OpenedDocument {
  id: string
  name: string
  shelf: SearchShelf
  projectId: string | null
  projectName: string | null
  isPage: boolean
}

const SHELF_OF_SCOPE = { files: 'project', officeShelf: 'office_shelf', personal: 'personal' } as const

export function useOpenedDocument(): OpenedDocument | null {
  return useFilePreviewStore(
    useShallow(({ file, hidden, context }) =>
      file && !hidden
        ? {
            id: file.id,
            name: documentTitle(file),
            shelf: SHELF_OF_SCOPE[context.scope ?? 'files'],
            projectId: context.projectId ?? null,
            projectName: context.projectName ?? null,
            isPage: context.shelf !== 'session' && !file.mailThread && isPage(file),
          }
        : null
    )
  )
}
