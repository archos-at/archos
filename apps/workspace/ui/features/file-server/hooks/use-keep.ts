'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { keepServerFiles, type ServerEntry } from '@/adapters/api/file-server-client'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { filesHref } from '../lib/address'
import { toldOf, type Filed, type Keeping } from '../lib/keeping'

export function useKeep(projectId: string): Keeping {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set())
  const [results, setResults] = useState<ReadonlyMap<string, Filed>>(() => new Map())

  const keep = async (entries: readonly ServerEntry[]): Promise<void> => {
    const asked = new Map(entries.map((entry) => [entry.path, entry]))
    setRunning((now) => new Set([...now, ...asked.keys()]))
    try {
      const { files } = await keepServerFiles(projectId, { paths: [...asked.keys()] })
      setResults((now) => new Map([...now, ...files.map((file) => [file.path, { file, size: asked.get(file.path)?.size, modified: asked.get(file.path)?.modified }] as const)]))
      const there = files.find(({ documentId }) => documentId !== null)
      const say = toldOf(files, (sentence, about) => t(sentence, about))
      if (there?.documentId) {
        const href = files.length === 1 ? documentFilesHref(projectId, there.documentId) : filesHref(projectId)
        const tell = files.some(({ status }) => status === 'failed') ? toast.warning : toast.success
        tell(say, { action: { label: t('place.show'), onClick: () => router.push(href) } })
      } else toast.error(say)
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      setRunning((now) => new Set([...now].filter((path) => !asked.has(path))))
    }
  }
  return { running, results, keep }
}
