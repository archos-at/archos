'use client'

import { createContext, useContext, useMemo } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { ZIP_MAX_FILES } from '@/lib/documents/zip-archive/zip-request'
import type { FileShelf } from '../lib/file-shelf'
import { downloadAsZip, zipRequestBody, type ZipTarget, type ZipToast } from '../lib/zip-download'

export interface ZipDownload {
  downloadDocuments: (documentIds: readonly string[], folderIds?: readonly string[]) => void
  downloadFolder: (folderId: string) => void
}

export const ZipDownloadContext = createContext<ZipDownload | null>(null)

export function useZipDownloadContext(): ZipDownload | null {
  return useContext(ZipDownloadContext)
}

export function useZipDownload(shelf: Pick<FileShelf, 'source' | 'projectId'>): ZipDownload {
  const t = useTranslations(filesCopy)
  const { source, projectId } = shelf
  return useMemo(() => {
    const run = (target: ZipTarget): void => {
      const id = `zip-download-${crypto.randomUUID()}`
      const notify: ZipToast = {
        preparing: (files) => void toast.loading(t('zipDownload.preparing', { count: files }), { id }),
        ready: (filename) => void toast.success(t('zipDownload.ready', { name: filename }), { id }),
        refused: (reason) => {
          const message =
            reason === 'too-many-files'
              ? t('zipDownload.tooManyFiles', { max: ZIP_MAX_FILES })
              : reason === 'too-large'
                ? t('zipDownload.tooLarge')
                : reason === 'nothing-to-download'
                  ? t('zipDownload.empty')
                  : t('zipDownload.failed')
          toast.error(message, { id })
        },
      }
      toast.loading(t('zipDownload.starting'), { id })
      void downloadAsZip(zipRequestBody({ source, projectId }, target), notify)
    }
    return {
      downloadDocuments: (documentIds, folderIds = []) => run({ documentIds, folderIds, name: t('zipDownload.selectionName') }),
      downloadFolder: (folderId) => run({ folderId }),
    }
  }, [source, projectId, t])
}
