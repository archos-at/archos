'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { documentQuestionArrival } from '../lib/document-question'
import { openSubjectFile } from '../lib/open-subject-file'
import { settleAddress } from '@/shared/utils/settle-address'

const ARRIVAL_PARAMS = ['ask', 'doc', 'file', 'shelf'] as const

export function useDocumentQuestionArrival(waiting: boolean): void {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const consumed = useRef<string | null>(null)

  useEffect(() => {
    if (waiting) return
    const arrival = documentQuestionArrival(searchParams)
    if (!arrival) return
    const token = searchParams?.toString() ?? ''
    if (consumed.current === token) return
    consumed.current = token
    useChatStore.getState().setComposerPrefill(arrival.ask, undefined, arrival.subject)
    void openSubjectFile(arrival.subject, null)
    if (!pathname) return
    const params = new URLSearchParams(token)
    for (const key of ARRIVAL_PARAMS) params.delete(key)
    const query = params.toString()
    settleAddress(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }))
  }, [waiting, searchParams, pathname, router])
}
