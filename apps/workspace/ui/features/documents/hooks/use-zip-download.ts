'use client'

import { createContext, useContext, useMemo } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { ZIP_MAX_FILES, ZIP_MAX_PAGES, type ZipRefusal } from '@/lib/documents/zip-archive/zip-request'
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
    const refusals: Record<ZipRefusal, string> = {
      'too-many-files': t('zipDownload.tooManyFiles', { max: ZIP_MAX_FILES }),
      'too-many-pages': t('zipDownload.tooManyPages', { max: ZIP_MAX_PAGES }),
      'too-large': t('zipDownload.tooLarge'),
      'nothing-to-download': t('zipDownload.empty'),
    }
    const run = (target: ZipTarget): void => {
      const id = `zip-download-${crypto.randomUUID()}`
      const notify: ZipToast = {
        downloading: ({ filename, files, pages }) =>
          void (pages > 0
            ? toast.success(t('zipDownload.drawingPages', { name: filename, count: pages }), { id })
            : toast.success(t('zipDownload.downloading', { name: filename, count: files }), { id })),
        refused: (reason) => void toast.error(reason === null ? t('zipDownload.failed') : refusals[reason], { id }),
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
