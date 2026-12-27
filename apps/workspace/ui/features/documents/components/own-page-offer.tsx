'use client'

import { useRouter } from 'next/navigation'
import { useOfferNewPageInOwnFiles } from '@/hooks/use-new-page-offer'
import { useNewPage } from '../hooks/use-new-page'
import { hrefOfDocument } from '../pages/lib/page-place'

const OWN_FILES = { scope: 'personal' } as const

/** Lets a page be started from anywhere: where no project is around, it goes into the person's own files. */
export function OwnPageOffer(): null {
  const router = useRouter()
  useOfferNewPageInOwnFiles(useNewPage({ shelf: OWN_FILES, folderId: null, onCreated: (page) => router.push(hrefOfDocument(page, page.id)) }))
  return null
}
