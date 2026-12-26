'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { getQuarantineReviewAccess, releaseQuarantinedDocument, type QuarantineReviewAccess } from '@/adapters/api/upload-screening-client'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { isFiledMail } from '@/shared/config/project-formats'

export function useHeldDecision({
  documentId,
  name,
  decidedText,
  onReleased,
}: {
  documentId: string
  name: string
  decidedText: string
  onReleased?: (status: string) => void
}) {
  const t = useTranslations(organizationCopy)
  const [access, setAccess] = useState<QuarantineReviewAccess | 'failed' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [released, setReleased] = useState(false)
  const [decidedElsewhere, setDecidedElsewhere] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getQuarantineReviewAccess(documentId, controller.signal)
      .then(setAccess)
      .catch(() => {
        if (!controller.signal.aborted) setAccess('failed')
      })
    return () => controller.abort()
  }, [documentId, attempt])

  const retry = useCallback(() => {
    setAccess(null)
    setAttempt((count) => count + 1)
  }, [])

  const release = async (): Promise<void> => {
    try {
      const { status } = await releaseQuarantinedDocument(documentId)
      setReleased(true)
      notifyDocumentsChanged()
      toast.success(t(isFiledMail(name) ? 'quarantine.releasedMail' : 'quarantine.released', { name }))
      onReleased?.(status)
    } catch (error) {
      const decided = error instanceof ApiRequestError && (error.status === 409 || error.status === 404)
      if (decided) {
        notifyDocumentsChanged()
        setDecidedElsewhere(true)
      }
      toast.error(decided ? decidedText : t('quarantine.releaseError'))
    }
  }

  return { access, retry, release, released, decidedElsewhere }
}
