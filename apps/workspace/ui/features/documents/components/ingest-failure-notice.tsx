'use client'

import type { FC } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { ingestFailureSentence } from '../lib/ingest-failure'

export function useIngestFailureText(errorMessage: string | null | undefined): string | null {
  const t = useTranslations(filesCopy)
  return errorMessage ? ingestFailureSentence(errorMessage, t) : null
}

export interface IngestFailureNoticeProps {
  errorMessage: string | null | undefined
  sentenceClassName?: string
  className?: string
  testId?: string
}

export const IngestFailureNotice: FC<IngestFailureNoticeProps> = ({ errorMessage, sentenceClassName, className, testId = 'ingest-failure' }) => {
  const t = useTranslations(filesCopy)
  return (
    <div className={className} data-testid={testId}>
      <p className={cn('break-words text-xs', sentenceClassName)}>{ingestFailureSentence(errorMessage, t)}</p>
    </div>
  )
}
