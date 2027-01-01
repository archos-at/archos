'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { askFilingPlace, askKeepPlan, fileIntoProject, type ServerEntry } from '@/adapters/api/file-server-client'
import { undoToast, uploadConflictRow, useNameConflictPrompt, type NameConflictPrompt } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { isKeepRunWorking, type StartKeepRun } from '@/lib/file-server/keep-runs/types'
import type { FilingPlace, KeptFile } from '@/lib/file-server/wire'
import { afterLayerSteps } from '@/shared/navigation/layer-steps'
import { folderOf, lastStep, stepsBelowMount } from '../lib/address'
import { copiedHref, COPIED_AT_ONCE, hasFailed, isHeavy, keptInTurn, mayUndoAll, newCopies, notCopied, type ChosenFolder, type Filed, type Keeping } from '../lib/keeping'
import { takeBack } from '../lib/take-back'
import { useCopyRuns } from './use-copy-runs'
import { useTellCopied } from './use-tell-copied'

const TOLD_MS = 20_000
const BESIDE_THE_WORK = 'bottom-right'
const CHOICES = ['replace', 'keep_both'] as const

export interface HeavyCopy {
  files: number
  bytes: number
  alreadyThere: number
  /** The folder on the server it is all of. */
  folder: string | null
  answer: (goOn: boolean) => void
}

export interface FolderQuestion {
  onServer: string
  newFolder: string
  alike?: FilingPlace['alike']
  answer: (choice: 'existing' | 'new' | 'other' | null) => void
}

export interface FolderPicking {
  count: number
  name: string
  answer: (into: ChosenFolder | null) => void
}

export interface AskingKeep extends Keeping {
  conflicts: NameConflictPrompt
  picking: FolderPicking | null
  heavy: HeavyCopy | null
  folderQuestion: FolderQuestion | null
}

interface StartedRun {
  id: string
  entries: ReadonlyMap<string, ServerEntry>
  folder: string | null
}

export function useKeep(projectId: string): AskingKeep {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const { say, describe } = useTellCopied()
  const router = useRouter()
  const { runs, store } = useCopyRuns(projectId)
  const [running, setRunning] = useState<ReadonlySet<string>>(() => new Set())
  const [results, setResults] = useState<ReadonlyMap<string, Filed>>(() => new Map())
  const [started, setStarted] = useState<readonly StartedRun[]>([])
  const [picking, setPicking] = useState<FolderPicking | null>(null)
  const [heavy, setHeavy] = useState<HeavyCopy | null>(null)
  const [folderQuestion, setFolderQuestion] = useState<FolderQuestion | null>(null)
  const conflicts = useNameConflictPrompt()

  const whileRunning = async <T>(paths: readonly string[], work: () => Promise<T>): Promise<T> => {
    setRunning((now) => new Set([...now, ...paths]))
    try {
      return await work()
    } finally {
      setRunning((now) => new Set([...now].filter((path) => !paths.includes(path))))
    }
  }

  const pickFolder = (count: number, name: string): Promise<ChosenFolder | null> =>
    new Promise((resolve) =>
      setPicking({
        count,
        name,
        answer: (into) => {
          setPicking(null)
          resolve(into)
        },
      })
    )

  /** Asks before a folder is made that the project may have already, or has made otherwise for itself. */
  const placeFor = async (folder: string, count: number, name: string): Promise<{ into?: ChosenFolder } | null> => {
    const place = await askFilingPlace(projectId, folder).catch(() => null)
    if (!place?.alike && !place?.startsTree) return {}
    const { alike, path } = place
    const choice = await new Promise<Parameters<FolderQuestion['answer']>[0]>((resolve) =>
      setFolderQuestion({
        onServer: path.split('/').length > 1 ? path : lastStep(folder),
        newFolder: path,
        alike,
        answer: (chosen) => {
          setFolderQuestion(null)
          resolve(chosen)
        },
      })
    )
    if (choice === null) return null
    if (choice === 'existing' && alike) return { into: { folderId: alike.folderId, label: alike.path } }
    if (choice === 'new') return {}
    const into = await pickFolder(count, name)
    return into && { into }
  }

  const agreed = (size: Omit<HeavyCopy, 'answer'>): Promise<boolean> =>
    isHeavy(size)
      ? new Promise((resolve) =>
          setHeavy({
            ...size,
            answer: (goOn) => {
              setHeavy(null)
              resolve(goOn)
            },
          })
        )
      : Promise.resolve(true)

  /** A name the project already has is the person's to decide, as with an upload: once, for all of them together. */
  const file = async (paths: readonly string[], into: ChosenFolder | undefined, told: (files: readonly KeptFile[]) => void): Promise<KeptFile[]> => {
    const where = into ? { folderId: into.folderId } : {}
    const copy = async (some: readonly string[], sameName: 'ask' | (typeof CHOICES)[number]): Promise<KeptFile[]> => {
      const files = await keptInTurn(some, async (few) => (await fileIntoProject(projectId, { paths: few, sameName, ...where })).files)
      told(files.filter(({ status }) => status !== 'name_taken'))
      return files
    }
    const files = await copy(paths, 'ask')
    const taken = files.flatMap(({ path, conflict }) => (conflict ? [uploadConflictRow({ key: path, path: stepsBelowMount(path).join('/'), name: conflict.name }, conflict)] : []))
    const settled = files.filter(({ status }) => status !== 'name_taken')
    if (taken.length === 0) return settled
    const answer = await conflicts.ask({ operation: 'copy', folderName: into?.label ?? t('place.files'), rows: taken })
    const follows = new Map(files.flatMap(({ path, conflict }) => (conflict?.samePlan && answer?.get(path) === 'replace' ? [[path, conflict.existingDocumentId] as const] : [])))
    for (const [path, documentId] of follows) {
      const followed = await fileIntoProject(projectId, { paths: [path], documentId, ...where }).then((sent) => sent.files, () => [notCopied(path)])
      told(followed)
      settled.push(...followed)
    }
    for (const sameName of CHOICES) {
      const chosen = taken.filter(({ key }) => answer?.get(key) === sameName && !follows.has(key)).map(({ key }) => key)
      settled.push(...(await copy(chosen, sameName)))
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

  const tell = (files: readonly KeptFile[], into: ChosenFolder | undefined): void => {
    if (files.every(({ documentId }) => documentId === null)) {
      toast.error(say(files))
      return
    }
    const show = { label: t('place.show'), onClick: () => void afterLayerSteps(() => router.push(copiedHref(projectId, files, into?.folderId))) }
    const sayIt = hasFailed(files) ? toast.warning : toast.success
    sayIt(say(files), { description: describe(files, into?.label), ...(mayUndoAll(files) ? { ...undoToast(t('place.undo'), () => undo(newCopies(files))), cancel: show } : { action: show }), duration: TOLD_MS, position: BESIDE_THE_WORK })
  }

  const copyFew = async (asked: ReadonlyMap<string, ServerEntry>, into?: ChosenFolder): Promise<void> => {
    let done = 0
    const told = (files: readonly KeptFile[]): void => {
      setResults((now) => new Map([...now, ...files.map((one) => [one.path, { file: one, size: asked.get(one.path)?.size, modified: asked.get(one.path)?.modified }] as const)]))
      done += files.length
    }
    try {
      const files = await file([...asked.keys()], into, told)
      if (files.length > 0) tell(files, into)
    } catch {
      toast.error(t('place.keepFailed'))
    } finally {
      if (done > 0) notifyDocumentsChanged()
    }
  }

  const start = async (what: Pick<StartKeepRun, 'paths' | 'folder'>, entries: ReadonlyMap<string, ServerEntry>, into?: ChosenFolder): Promise<void> => {
    try {
      const { id } = await store.startCopy({ ...what, sameName: 'ask', ...(into ? { folderId: into.folderId } : {}) })
      setStarted((now) => [...now, { id, entries, folder: what.folder ?? null }])
    } catch {
      toast.error(t('place.keepFailed'))
    }
  }

  const keep = async (entries: readonly ServerEntry[], picked?: ChosenFolder): Promise<boolean> => {
    const fresh = new Set(entries.filter((entry) => !entry.in_project).map(({ path }) => folderOf(path)))
    const place = picked || fresh.size !== 1 ? { into: picked } : await placeFor([...fresh][0], entries.length, lastStep(entries[0].path))
    if (!place) return false
    const { into } = place
    const asked = new Map(entries.map((entry) => [entry.path, entry]))
    const paths = [...asked.keys()]
    if (paths.length > COPIED_AT_ONCE && !(await agreed({ files: paths.length, bytes: entries.reduce((sum, { size = 0 }) => sum + size, 0), alreadyThere: 0, folder: null }))) return false
    await whileRunning(paths, () => (paths.length > COPIED_AT_ONCE ? start({ paths }, asked, into) : copyFew(asked, into)))
    return true
  }

  const chooseFor = (entries: readonly ServerEntry[]): void =>
    void pickFolder(entries.length, lastStep(entries[0].path)).then((into) => into && keep(entries, into))

  const keepFolder = (path: string): Promise<void> =>
    whileRunning([path], async () => {
      const name = lastStep(path)
      const plan = await askKeepPlan(projectId, path).catch(() => null)
      if (!plan) toast.error(t('place.keepFailed'))
      else if (plan.files > plan.most || !plan.complete) toast.error(t(plan.complete ? 'place.folderTooMany' : 'place.folderFarTooMany', { name, formatted: count(plan.files), most: count(plan.most) }))
      else if (plan.files === 0) toast.success(t(plan.alreadyThere > 0 ? 'place.folderAllThere' : plan.notTaken > 0 ? 'place.folderNotTaken' : 'place.folderEmpty', { name }))
      else {
        const place = await placeFor(path, plan.files, name)
        if (place && (await agreed({ ...plan, folder: path }))) await start({ folder: path }, new Map(), place.into)
      }
    })

  const going = started.flatMap(({ id, entries, folder }) => runs.flatMap((run) => (run.id === id ? [{ run, entries, folder }] : [])))
  const became = new Map([
    ...results,
    ...going.flatMap(({ run, entries }) =>
      run.files.filter(({ status }) => status !== 'name_taken').map((one): [string, Filed] => [one.path, { file: one, size: entries.get(one.path)?.size, modified: entries.get(one.path)?.modified }])
    ),
  ])
  const stillCopying = going.filter(({ run }) => isKeepRunWorking(run)).flatMap(({ run, entries, folder }) => {
    const done = new Set(run.files.map(({ path }) => path))
    return [...[...entries.keys()].filter((path) => !done.has(path)), ...(folder ? [folder] : [])]
  })

  return { running: new Set([...running, ...stillCopying]), results: became, keep, keepFolder, chooseFor, conflicts, picking, heavy, folderQuestion }
}
