'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { keepServerFiles } from '@/adapters/api/file-server-client'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { KeptFile } from '@/lib/file-server/wire'
import { toldOf } from '../lib/keeping'

export interface Keeping {
  /** On their way into the project now. */
  running: ReadonlySet<string>
  /** What became of each file since the page was opened. */
  results: ReadonlyMap<string, KeptFile>
  keep: (paths: readonly string[]) => Promise<void>
}

export function useKeep(projectId: string): Keeping {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set())
  const [results, setResults] = useState<ReadonlyMap<string, KeptFile>>(() => new Map())

  const keep = async (paths: readonly string[]): Promise<void> => {
    setRunning((now) => new Set([...now, ...paths]))
    try {
      const { files } = await keepServerFiles(projectId, { paths: [...paths] })
      setResults((now) => new Map([...now, ...files.map((file) => [file.path, file] as const)]))
      const there = files.find(({ documentId }) => documentId !== null)
      const say = toldOf(files, (sentence, about) => t(sentence, about))
      if (there?.documentId) {
        const href = files.length === 1 ? documentFilesHref(projectId, there.documentId) : `/app/projects/${encodeURIComponent(projectId)}/files`
        const tell = files.some(({ status }) => status === 'failed') ? toast.warning : toast.success
        tell(say, { action: { label: t('place.show'), onClick: () => router.push(href) } })
      } else toast.error(say)
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      setRunning((now) => new Set([...now].filter((path) => !paths.includes(path))))
    }
  }
  return { running, results, keep }
}
