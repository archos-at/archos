import { useShallow } from 'zustand/react/shallow'

import { documentDisplayName } from '@/lib/documents/display-name'
import type { SearchShelf } from '@/lib/search/search-wire'
import { useFilePreviewStore } from './stores/file-preview-store'

export interface OpenedDocument {
  id: string
  name: string
  shelf: SearchShelf
  projectId: string | null
  projectName: string | null
}

const SHELF_OF_SCOPE = { files: 'project', officeShelf: 'office_shelf', personal: 'personal' } as const

export function useOpenedDocument(): OpenedDocument | null {
  return useFilePreviewStore(
    useShallow(({ file, hidden, context }) =>
      file && !hidden
        ? {
            id: file.id,
            name: documentDisplayName(file),
            shelf: SHELF_OF_SCOPE[context.scope ?? 'files'],
            projectId: context.projectId ?? null,
            projectName: context.projectName ?? null,
          }
        : null
    )
  )
}
