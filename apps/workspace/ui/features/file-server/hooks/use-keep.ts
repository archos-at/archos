'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { fileIntoProject, type ServerEntry } from '@/adapters/api/file-server-client'
import { documentFilesHref, uploadConflictRow, useNameConflictPrompt, type NameConflictPrompt } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { KeptFile } from '@/lib/file-server/wire'
import { filesHref, stepsBelowMount } from '../lib/address'
import { toldOf, type Filed, type Keeping } from '../lib/keeping'

const CHOICES = ['replace', 'keep_both'] as const

export function useKeep(projectId: string): Keeping & { conflicts: NameConflictPrompt } {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set())
  const [results, setResults] = useState<ReadonlyMap<string, Filed>>(() => new Map())

  const conflicts = useNameConflictPrompt()

  /** A name the project already has is the person's to decide, as with an upload. */
  const file = async (paths: readonly string[]): Promise<KeptFile[]> => {
    const { files } = await fileIntoProject(projectId, { paths: [...paths], sameName: 'ask' })
    const taken = files.flatMap(({ path, conflict }) => (conflict ? [uploadConflictRow({ key: path, path: stepsBelowMount(path).join('/'), name: conflict.name }, conflict)] : []))
    const settled = files.filter(({ status }) => status !== 'name_taken')
    if (taken.length === 0) return settled
    const answer = await conflicts.ask({ operation: 'copy', folderName: t('place.files'), rows: taken })
    for (const sameName of CHOICES) {
      const chosen = taken.filter(({ key }) => answer?.get(key) === sameName).map(({ key }) => key)
      if (chosen.length > 0) settled.push(...(await fileIntoProject(projectId, { paths: chosen, sameName })).files)
    }
    return settled
  }

  const keep = async (entries: readonly ServerEntry[]): Promise<void> => {
    const asked = new Map(entries.map((entry) => [entry.path, entry]))
    setRunning((now) => new Set([...now, ...asked.keys()]))
    try {
      const files = await file([...asked.keys()])
      if (files.length === 0) return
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
  return { running, results, keep, conflicts }
}
