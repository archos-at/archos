'use client'

import { toast } from 'sonner'
import { serverFileHref } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { downloadFetched } from '@/lib/browser-download'
import { lastStep } from '../lib/address'

/** Saves a file of the server on this computer, and says so when that did not work. */
export function useDownload(projectId: string): (path: string) => void {
  const t = useTranslations(fileServerCopy)
  const download = async (path: string): Promise<void> => {
    const { saved } = await downloadFetched(serverFileHref(projectId, path), lastStep(path))
    if (!saved) toast.error(t('place.downloadFailed', { name: lastStep(path) }))
  }
  return (path) => void download(path)
}
