'use client'

import { useEffect } from 'react'

import { useOpenedDocument } from '@/features/documents/opened-document'
import { rememberOpened } from '../lib/recent-opened'
import { documentHitHref } from '../lib/search-hrefs'

export function useRememberOpenedDocument(owner: string | null): void {
  const opened = useOpenedDocument()
  useEffect(() => {
    if (!owner || !opened) return
    rememberOpened(owner, {
      kind: 'document',
      title: opened.name,
      projectName: opened.projectName,
      folderName: null,
      officeShelf: opened.shelf === 'office_shelf',
      href: documentHitHref(opened),
      ...(opened.isPage && { page: true }),
    })
  }, [owner, opened])
}
