'use client'

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { dropUrlParams } from '@/shared/utils/drop-url-params'
import { documentQuestionArrival } from '../lib/document-question'
import { openSubjectFile } from '../lib/open-subject-file'

const ARRIVAL_PARAMS = ['ask', 'doc', 'file', 'shelf'] as const

export function useDocumentQuestionArrival(waiting: boolean): void {
  const searchParams = useSearchParams()
  const consumed = useRef<string | null>(null)

  useEffect(() => {
    if (waiting) return
    const arrival = documentQuestionArrival(searchParams)
    if (!arrival) return
    const token = searchParams?.toString() ?? ''
    if (consumed.current === token) return
    consumed.current = token
    useChatStore.getState().setComposerPrefill(arrival.ask, undefined, arrival.subject ?? undefined)
    if (arrival.subject) void openSubjectFile(arrival.subject, null)
    dropUrlParams(...ARRIVAL_PARAMS)
  }, [waiting, searchParams])
}
