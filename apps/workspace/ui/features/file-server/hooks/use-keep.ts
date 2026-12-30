'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { fileIntoProject, listServerFilesBelow, type ServerEntry } from '@/adapters/api/file-server-client'
import { documentFilesHref, undoToast, uploadConflictRow, useNameConflictPrompt, type NameConflictPrompt } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { KEEP_IN_ONE_GO, type KeptFile } from '@/lib/file-server/wire'
import { filesHref, lastStep, stepsBelowMount } from '../lib/address'
import { byStatus, goesInSteps, keptInTurn, toldOf, whereaboutsOf, type ChosenFolder, type Filed, type Keeping } from '../lib/keeping'
import { takeBack } from '../lib/take-back'

const CHOICES = ['replace', 'keep_both'] as const

export interface AskingKeep extends Keeping {
  conflicts: NameConflictPrompt
  /** The files a folder is being picked for. */
  choosing: readonly ServerEntry[] | null
  stopChoosing: () => void
}

export function useKeep(projectId: string): AskingKeep {
  const t = useTranslations(fileServerCopy)
  const router = useRouter()
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set())
  const [results, setResults] = useState<ReadonlyMap<string, Filed>>(() => new Map())
  const [choosing, setChoosing] = useState<readonly ServerEntry[] | null>(null)
  const conflicts = useNameConflictPrompt()

  const whileRunning = async (paths: readonly string[], work: () => Promise<void>): Promise<void> => {
    setRunning((now) => new Set([...now, ...paths]))
    try {
      await work()
    } finally {
      setRunning((now) => new Set([...now].filter((path) => !paths.includes(path))))
    }
  }

  /** A name the project already has is the person's to decide, as with an upload: once, for all of them together. */
  const file = async (paths: readonly string[], into: ChosenFolder | undefined, told: (files: readonly KeptFile[]) => void): Promise<KeptFile[]> => {
    const where = into ? { folderId: into.folderId } : {}
    const copy = (sameName: 'ask' | (typeof CHOICES)[number]) => async (some: string[]) => (await fileIntoProject(projectId, { paths: some, sameName, ...where })).files
    const files = await keptInTurn(paths, copy('ask'), told)
    const taken = files.flatMap(({ path, conflict }) => (conflict ? [uploadConflictRow({ key: path, path: stepsBelowMount(path).join('/'), name: conflict.name }, conflict)] : []))
    const settled = files.filter(({ status }) => status !== 'name_taken')
    if (taken.length === 0) return settled
    const answer = await conflicts.ask({ operation: 'copy', folderName: into?.label ?? t('place.files'), rows: taken })
    for (const sameName of CHOICES) {
      const chosen = taken.filter(({ key }) => answer?.get(key) === sameName).map(({ key }) => key)
      settled.push(...(await keptInTurn(chosen, copy(sameName), told)))
    }
    return settled
  }

  const undo = async (files: readonly KeptFile[]): Promise<void> => {
    const gone = await takeBack(files.flatMap(({ documentId }) => documentId ?? []))
    setResults((now) => new Map([...now].map(([path, filed]) => [path, filed.file.documentId !== null && gone.has(filed.file.documentId) ? { ...filed, undone: true } : filed])))
    notifyDocumentsChanged()
    if (gone.size > 0) toast.success(t('place.undone', { count: gone.size, name: files[0].name }))
    if (gone.size < files.length) toast.error(t('place.undoFailed', { count: files.length - gone.size }))
  }

  const describe = (files: readonly KeptFile[], into: ChosenFolder | undefined): string | undefined => {
    const where = whereaboutsOf(files, into?.label)
    if (!where) return undefined
    const alike = files.flatMap(({ sameAs }) => (sameAs ? [sameAs.name] : []))
    return [t(`place.went.${where.at}`, where.at === 'several' ? { count: where.count } : { folder: 'folder' in where ? where.folder : '' }), t('place.serverUnchanged'), alike.length > 0 && t('place.sameAs', { count: alike.length, name: alike[0] })].filter(Boolean).join(' ')
  }

  const tell = (files: readonly KeptFile[], into: ChosenFolder | undefined): void => {
    const say = toldOf(files, (sentence, about) => t(sentence, about))
    const there = files.find(({ documentId }) => documentId !== null)
    if (!there?.documentId) {
      toast.error(say)
      return
    }
    const { kept, new_version: updated, failed } = byStatus(files)
    const href = files.length === 1 ? documentFilesHref(projectId, there.documentId) : filesHref(projectId)
    const show = { label: t('place.show'), onClick: () => router.push(href) }
    const mayUndo = kept.length > 0 && updated.length === 0
    const sayIt = failed.length > 0 ? toast.warning : toast.success
    sayIt(say, { description: describe(files, into), ...(mayUndo ? { ...undoToast(t('place.undo'), () => undo(kept)), cancel: show } : { action: show }) })
  }

  const copy = async (entries: readonly ServerEntry[], into?: ChosenFolder): Promise<void> => {
    const asked = new Map(entries.map((entry) => [entry.path, entry]))
    const steps = goesInSteps(asked.size)
    let done = 0
    const progress = steps ? toast.loading(t('place.copying', { done, count: asked.size })) : undefined
    const told = (files: readonly KeptFile[]): void => {
      const settled = files.filter(({ status }) => status !== 'name_taken')
      setResults((now) => new Map([...now, ...settled.map((one) => [one.path, { file: one, size: asked.get(one.path)?.size, modified: asked.get(one.path)?.modified }] as const)]))
      done += settled.length
      if (steps) toast.loading(t('place.copying', { done, count: asked.size }), { id: progress })
    }
    try {
      const files = await file([...asked.keys()], into, told)
      if (files.length > 0) tell(files, into)
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      if (steps) toast.dismiss(progress)
      if (done > 0) notifyDocumentsChanged()
    }
  }

  const keep = (entries: readonly ServerEntry[], into?: ChosenFolder): Promise<void> => whileRunning(entries.map(({ path }) => path), () => copy(entries, into))

  const keepFolder = (path: string): Promise<void> =>
    whileRunning([path], async () => {
      const name = lastStep(path)
      const listing = await listServerFilesBelow(projectId, path).catch(() => null)
      if (!listing) {
        toast.error(t('place.keepFailed'))
        return
      }
      if (listing.total > KEEP_IN_ONE_GO || !listing.complete) {
        toast.error(t('place.folderTooMany', { name, count: listing.total, most: KEEP_IN_ONE_GO }))
        return
      }
      const missing = listing.entries.filter(({ kind, in_project: copied }) => kind === 'file' && (!copied || copied.newer))
      if (missing.length > 0) await keep(missing)
      else toast.success(t(listing.total === 0 ? 'place.folderEmpty' : 'place.folderAllThere', { name }))
    })

  return { running, results, keep, keepFolder, chooseFor: setChoosing, conflicts, choosing, stopChoosing: () => setChoosing(null) }
}
