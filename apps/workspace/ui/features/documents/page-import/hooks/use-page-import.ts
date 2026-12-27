'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { UploadScreeningPolicyUnavailableError } from '@/adapters/api/upload-screening-policy'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { formatBytes } from '@/lib/format'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { FolderItem } from '../../file-types'
import type { FileShelf, ShelfUploadApi } from '../../lib/file-shelf'
import { MAX_ZIP_ENTRIES, MAX_ZIP_UNPACKED_BYTES } from '../../lib/zip-admission'
import { isZipArchive } from '../../lib/zip-types'
import { hrefOfDocument } from '../../pages/lib/page-place'
import { pageShelfOf } from '../../hooks/use-file-workspace-new-page'
import { isExportedPageName, mayHoldPageExport, type OtherExportFormat } from '../lib/archive-kind'
import type { PageImportPlan } from '../lib/page-import-plan'
import type { ExportRefusal, TakenFiles } from '../lib/read-page-export'
import type { PageImportProgress, PageImportResult } from '../lib/run-page-import'

export type PageImportStep =
  | { readonly kind: 'closed' }
  | { readonly kind: 'choose'; readonly problem: string | null }
  | { readonly kind: 'reading' }
  | { readonly kind: 'otherFormat'; readonly format: OtherExportFormat }
  | { readonly kind: 'offer'; readonly plan: PageImportPlan; readonly released: ReadonlySet<string>; readonly failed: boolean }
  | { readonly kind: 'running'; readonly progress: PageImportProgress; readonly stopping: boolean }
  | { readonly kind: 'done'; readonly result: PageImportResult }

export interface PageImportOptions {
  shelf: Pick<FileShelf, 'source' | 'projectId' | 'endpoints'>
  folders: readonly FolderItem[]
  refusalOf: ShelfUploadApi['refusalOf']
  onImported: () => void
}

type GoesOn = 'everything' | 'theRest' | 'nothing'

const CLOSED: PageImportStep = { kind: 'closed' }

const isPlainFile = (name: string): boolean => !isZipArchive({ name }) && !isExportedPageName(name)

const askBeforeLeaving = (event: BeforeUnloadEvent): void => event.preventDefault()

export function usePageImport({ shelf, folders, refusalOf, onImported }: PageImportOptions) {
  const t = useTranslations(pagesCopy)
  const tFiles = useTranslations(filesCopy)
  const [step, setStep] = useState<PageImportStep>(CLOSED)
  const [folderId, setFolderId] = useState<string | null>(null)
  const decide = useRef<((goesOn: GoesOn) => void) | null>(null)
  const running = useRef<AbortController | null>(null)
  const onScreen = useRef(true)
  const folder = folders.find(({ id }) => id === folderId) ?? null

  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
    }
  }, [])

  const isRunning = step.kind === 'running'
  useEffect(() => {
    if (!isRunning) return
    window.addEventListener('beforeunload', askBeforeLeaving)
    return () => window.removeEventListener('beforeunload', askBeforeLeaving)
  }, [isRunning])

  const tooMuch = useCallback((reason: ExportRefusal) => t(`import.refusal.${reason}`, { count: MAX_ZIP_ENTRIES, size: formatBytes(MAX_ZIP_UNPACKED_BYTES) }), [t])

  const prepare = useCallback(
    async (files: readonly File[], into: string | null) => {
      const { preparePageImport } = await import('../lib/prepare-page-import')
      return preparePageImport(files, { projectId: shelf.projectId, path: folders.find(({ id }) => id === into)?.path ?? null, refusalOf })
    },
    [shelf.projectId, folders, refusalOf]
  )

  const settle = useCallback((goesOn: GoesOn) => {
    setStep(CLOSED)
    decide.current?.(goesOn)
    decide.current = null
  }, [])

  const ask = useCallback((next: PageImportStep, files: readonly File[], taken: TakenFiles): Promise<File[]> => {
    setStep(next)
    return new Promise((resolve) => {
      const goingOn = { everything: files.flatMap((file) => taken.get(file) ?? [file]), theRest: files.filter((file) => !taken.has(file)), nothing: [] }
      decide.current = (goesOn) => resolve(goingOn[goesOn])
    })
  }, [])

  /** Takes an exported set of pages out of a drop and answers, once it is dealt with, what is left to upload as files. */
  const offer = useStableCallback(async (files: File[], into: string | null): Promise<File[]> => {
    if (!mayHoldPageExport(files)) return files
    const reading = toast.loading(tFiles('zip.reading'))
    const prepared = await prepare(files, into)
      .catch((error: unknown) => {
        if (error instanceof UploadScreeningPolicyUnavailableError) throw error
        return { kind: 'none' } as const
      })
      .finally(() => toast.dismiss(reading))
    if (prepared.kind === 'none') return files
    setFolderId(into)
    if (prepared.kind === 'refused') return ask({ kind: 'choose', problem: tooMuch(prepared.reason) }, files, new Map(files.filter(({ name }) => !isPlainFile(name)).map((file) => [file, [file]])))
    if (prepared.kind === 'otherFormat') return ask({ kind: 'otherFormat', format: prepared.format }, files, prepared.taken)
    return ask({ kind: 'offer', plan: prepared.plan, released: new Set(), failed: false }, files, prepared.taken)
  })

  const choose = useCallback((into: string | null) => {
    setFolderId(into)
    setStep({ kind: 'choose', problem: null })
  }, [])

  /** Reads the one file picked in the dialog and answers it back if it is to be uploaded as files after all. */
  const pick = useStableCallback(async (file: File): Promise<File[]> => {
    decide.current?.('theRest')
    decide.current = null
    setStep({ kind: 'reading' })
    try {
      const prepared = await prepare([file], folderId)
      if (prepared.kind === 'plan') return await ask({ kind: 'offer', plan: prepared.plan, released: new Set(), failed: false }, [file], prepared.taken)
      if (prepared.kind === 'otherFormat') return await ask({ kind: 'otherFormat', format: prepared.format }, [file], prepared.taken)
      setStep({ kind: 'choose', problem: prepared.kind === 'none' ? t('import.notFound', { name: file.name }) : tooMuch(prepared.reason) })
    } catch (error) {
      const unavailable = error instanceof UploadScreeningPolicyUnavailableError
      setStep({ kind: 'choose', problem: unavailable ? tFiles('errors.screeningPolicyUnavailable') : t('import.readFailed') })
    }
    return []
  })

  const release = useCallback((keys: readonly string[], released: boolean) => {
    setStep((current) => {
      if (current.kind !== 'offer') return current
      const next = new Set(current.released)
      for (const key of keys) {
        if (released) next.add(key)
        else next.delete(key)
      }
      return { ...current, released: next }
    })
  }, [])

  const start = useStableCallback(async () => {
    if (step.kind !== 'offer') return
    const { plan, released } = step
    const controller = new AbortController()
    running.current = controller
    setStep({ kind: 'running', progress: { done: 0, total: plan.pages.length + plan.files.length, name: '' }, stopping: false })
    try {
      const [{ runPageImport }, { pageImportRequests }] = await Promise.all([import('../lib/run-page-import'), import('../lib/page-import-requests')])
      const pageShelf = pageShelfOf(shelf)
      const place = { scope: pageShelf.scope ?? 'project', projectId: shelf.projectId }
      const result = await runPageImport({
        plan,
        released,
        targetFolderId: folderId,
        requests: pageImportRequests(pageShelf, shelf.endpoints.folders, folderId),
        hrefOf: (documentId) => hrefOfDocument(place, documentId),
        onProgress: (progress) => setStep((current) => (current.kind === 'running' ? { ...current, progress } : current)),
        signal: controller.signal,
      })
      if (!onScreen.current) toast.success(t('import.done.title', { count: result.pages }))
      setStep({ kind: 'done', result })
      notifyDocumentsChanged()
      onImported()
    } catch {
      setStep({ kind: 'offer', plan, released, failed: true })
    }
  })

  const stop = useCallback(() => {
    running.current?.abort()
    setStep((current) => (current.kind === 'running' ? { ...current, stopping: true } : current))
  }, [])

  return {
    step,
    open: step.kind !== 'closed',
    folder,
    folderId,
    offer,
    choose,
    pick,
    release,
    start,
    stop,
    uploadAsFiles: useCallback(() => settle('everything'), [settle]),
    close: useCallback(() => settle(step.kind === 'offer' ? 'nothing' : 'theRest'), [settle, step.kind]),
  }
}

export type PageImport = ReturnType<typeof usePageImport>
