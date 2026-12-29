'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { settleAddress } from '@/shared/utils/settle-address'
import type { FileItem } from '../file-types'
import { clearDocumentLocus } from '../lib/document-locus'
import { COMPARE_PARAM } from '../lib/revision-compare-link'
import type { LinkedDocuments } from './use-linked-documents'

/** Says once that the address names something that is not there, and takes the name out of it. */
export function useDropMissingLink({ missing, missingName }: LinkedDocuments, files: readonly FileItem[]): void {
  const t = useTranslations(filesCopy)
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const openedHere = useRef<string | null>(null)

  useEffect(() => {
    const doc = searchParams?.get('doc') ?? null
    // A document that was here under this address was deleted or moved by the reader, who knows.
    if (doc !== null && files.some((file) => file.id === doc)) openedHere.current = doc
    else if (openedHere.current !== doc) openedHere.current = null
    const gone = (id: string | null): boolean => id !== null && id !== openedHere.current && missing.has(id)
    const docGone = gone(doc)
    const compareGone = gone(searchParams?.get(COMPARE_PARAM) ?? null)
    const modelGone =
      missingName !== null &&
      searchParams?.get('model')?.trim() === missingName &&
      !files.some((file) => file.filename.toLowerCase() === missingName.toLowerCase())
    if (!docGone && !compareGone && !modelGone) return

    toast.error(t(modelGone ? 'linkGone.model' : 'linkGone.document'), { id: 'link-gone' })
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    if (docGone) {
      params.delete('doc')
      clearDocumentLocus(params)
    }
    if (docGone || compareGone) params.delete(COMPARE_PARAM)
    if (modelGone) params.delete('model')
    const query = params.toString()
    settleAddress(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }))
  }, [searchParams, files, missing, missingName, t, router, pathname])
}
