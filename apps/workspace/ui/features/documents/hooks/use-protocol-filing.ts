'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast, type ExternalToast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentFilesHref } from '../lib/document-question'
import { fileProtocol, ProtocolFilingError, type ProtocolExportHref, type ProtocolFilingTarget } from '../lib/protocol-filing'

/** Files an exported protocol into the project and says what became of it, on the toaster `toastOptions` picks. */
export function useProtocolFiling(toastOptions: (options?: ExternalToast) => ExternalToast = (options = {}) => options) {
  const t = useTranslations(filesCopy)
  const router = useRouter()
  const [filing, setFiling] = useState(false)
  const filedHere = useRef(new Map<string, string>())

  const file = async (href: ProtocolExportHref, target: ProtocolFilingTarget, stem: string): Promise<void> => {
    setFiling(true)
    try {
      const filed = await fileProtocol(href, target, stem)
      const again = filedHere.current.get(filed.filename) === filed.documentId
      filedHere.current.set(filed.filename, filed.documentId)
      const message = filed.unchanged
        ? t('review.export.filedUnchanged', { name: filed.filename })
        : again
          ? t('review.export.filedAgain', { name: filed.filename })
          : t('review.export.filed', { name: filed.filename })
      toast.success(
        message,
        toastOptions({
          action: {
            label: t('review.export.openFiled'),
            onClick: () => router.push(documentFilesHref(target.projectId, filed.documentId)),
          },
        })
      )
    } catch (error) {
      const taken = error instanceof ProtocolFilingError && error.reason === 'name-taken'
      toast.error(taken ? t('review.export.fileNameTaken', { name: stem }) : t('review.export.fileFailed'), toastOptions())
    } finally {
      setFiling(false)
    }
  }

  return { filing, file }
}
