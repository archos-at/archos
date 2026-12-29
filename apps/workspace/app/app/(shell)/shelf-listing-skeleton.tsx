'use client'

import type { JSX } from 'react'
import { FileBrowserSkeleton } from '@/features/documents/components/file-browser-skeleton'
import { usePhoneLayout } from '@/features/documents/hooks/use-phone-layout'
import { fileViewFor, useViewPreference } from '@/features/documents/hooks/use-view-preference'

/** A shelf's folders and files on their way, in the view the reader keeps: what the workspace draws while it reads. */
export function ShelfListingSkeleton(): JSX.Element {
  const [chosen] = useViewPreference()
  const phone = usePhoneLayout()
  return <FileBrowserSkeleton view={fileViewFor(chosen, [], phone)} withFolders />
}
