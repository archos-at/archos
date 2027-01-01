'use client'

import { Fragment, useMemo, useRef, useState, type DragEvent } from 'react'
import { ArrowDown, Check, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { NameConflictResolution } from '@/lib/documents/name-conflict-wire'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import { tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { folderTreeOf, pathOf, projectOfInput, type FolderNode } from './folders-of-result'
import { fileStaged, sendFile, type Filed, type Shelf } from './send-file'

interface Dropped {
  key: number
  name: string
  size: number
  shelf: Shelf
  folder: string
  outcome: Filed | { state: 'sending' } | { state: 'skipped' }
}

const PROJECT = 'project'

export function FileDropView({ app, input, result }: Pick<ViewProps, 'app' | 'input' | 'result'>) {
  const t = useTranslations(mcpAppsCopy)
  const root = useMemo(() => (result ? folderTreeOf(result) : null), [result])
  const projectId = projectOfInput(input)
  if (!result) return <Waiting />
  if (!root || !projectId) return <Unreadable />
  if (!root.mayFile && root.inside.length === 0) return <Notice testId="file-drop-read-only">{t('fileDrop.readOnly')}</Notice>
  return <DropZone app={app} projectId={projectId} root={root} />
}

function DropZone({ app, projectId, root }: { app: ViewProps['app']; projectId: string; root: FolderNode }) {
  const t = useTranslations(mcpAppsCopy)
  const [place, setPlace] = useState(root)
  const [dropped, setDropped] = useState<Dropped[]>([])
  const [over, setOver] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const line = useRef(Promise.resolve())
  const count = useRef(0)
  const filed = useRef(new Map<number, string>())
  const nameOf = (node: FolderNode) => node.name || t('fileDrop.projectRoot')

  const settle = (key: number, name: string, folder: string, outcome: Dropped['outcome']) => {
    setDropped((held) => held.map((one) => (one.key === key ? { ...one, outcome } : one)))
    if (outcome.state !== 'filed') return
    filed.current.set(key, `"${name}"${outcome.documentId ? ` (document ${outcome.documentId})` : ''} into ${folder}`)
    void tellAssistant(app, `The person filed from their computer: ${[...filed.current.values()].join('; ')}.`)
  }

  const take = (files: readonly File[], into: FolderNode) => {
    if (!into.mayFile) return
    const shelf = { projectId, folderId: into.id }
    const folder = pathOf(into) || t('fileDrop.projectRoot')
    const taken = files.map((file) => ({ file, key: (count.current += 1) }))
    setDropped((held) => [...taken.map(({ file, key }) => ({ key, name: file.name, size: file.size, shelf, folder, outcome: { state: 'sending' as const } })), ...held])
    for (const { file, key } of taken) {
      line.current = line.current.then(async () => settle(key, file.name, folder, await sendFile(app, shelf, file)))
    }
  }

  const answerConflict = async ({ key, name, shelf, folder, outcome }: Dropped, answer: NameConflictResolution) => {
    if (outcome.state !== 'conflict') return
    if (answer === 'skip') return settle(key, name, folder, { state: 'skipped' })
    settle(key, name, folder, { state: 'sending' })
    settle(key, name, folder, await fileStaged(app, shelf, name, outcome.stagedFileId, answer))
  }

  const dropOnto = (node: FolderNode) => ({
    onDragOver: (event: DragEvent) => {
      event.stopPropagation()
      if (!node.mayFile) return
      event.preventDefault()
      setOver(node.id ?? PROJECT)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null)
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      event.stopPropagation()
      setOver(null)
      take([...event.dataTransfer.files], node)
    },
  })
  const isOver = (node: FolderNode) => over === (node.id ?? PROJECT)
  const steps = [...place.above, place]
  const zone = useRef<HTMLDivElement>(null)
  useHeightGlide(zone, place.id)

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={zone}
        data-testid="file-drop-zone"
        data-over={isOver(place) || undefined}
        {...dropOnto(place)}
        className="group/zone bg-desk rounded-surface data-over:bg-pressed flex flex-col gap-3 p-3 transition-colors duration-quick"
      >
        <nav aria-label={t('fileDrop.folder')} className="flex min-h-8 flex-wrap items-center gap-0.5 text-sm">
          {steps.map((node, index) => (
            <Fragment key={node.id ?? PROJECT}>
              {index > 0 && <ChevronRight aria-hidden className="text-muted-foreground size-3.5 shrink-0" />}
              {node === place ? (
                <span aria-current="page" className="px-1.5 font-medium">
                  {nameOf(node)}
                </span>
              ) : (
                <Button variant="ghost" size="sm" className="px-1.5" data-testid="file-drop-back" onClick={() => setPlace(node)}>
                  {nameOf(node)}
                </Button>
              )}
            </Fragment>
          ))}
        </nav>
        {place.inside.length > 0 && (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2" data-testid="file-drop-folders">
            {place.inside.map((node) => (
              <li key={node.id}>
                <button
                  type="button"
                  data-testid="file-drop-folder"
                  onClick={() => setPlace(node)}
                  {...dropOnto(node)}
                  className={cn(
                    'bg-sheet rounded-surface hover:bg-sheet-hover flex h-14 w-full items-center gap-2.5 px-3 text-left text-sm shadow-sm transition-[transform,background-color,box-shadow] duration-quick motion-reduce:transition-none',
                    FOCUS_RING,
                    isOver(node) && 'ring-foreground scale-[1.02] shadow-md ring-2',
                  )}
                >
                  {isOver(node) ? <FolderOpen aria-hidden className="size-5 shrink-0" /> : <Folder aria-hidden className="text-muted-foreground size-5 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate font-medium" title={node.name}>
                    {node.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {place.mayFile ? (
          <div className="border-foreground/20 rounded-surface group-data-over/zone:border-foreground flex flex-col items-center gap-3 border border-dashed px-4 py-8 text-center transition-colors duration-quick">
            <SheetsMark lifted={isOver(place)} />
            <p className="text-sm text-balance">{t(place.inside.length > 0 ? 'fileDrop.dropOrOnFolder' : 'fileDrop.drop', { folder: nameOf(place) })}</p>
            <Button size="sm" data-testid="file-drop-choose" onClick={() => picker.current?.click()}>
              {t('fileDrop.choose')}
            </Button>
          </div>
        ) : (
          <Notice testId="file-drop-go-on">{t('fileDrop.goOn')}</Notice>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label={t('fileDrop.choose')}
          onChange={(event) => {
            take([...(event.target.files ?? [])], place)
            event.target.value = ''
          }}
        />
      </div>
      {dropped.length > 0 && (
        <ul className="flex flex-col" data-testid="file-drop-files" aria-live="polite">
          {dropped.map((file) => (
            <DroppedFile key={file.key} file={file} onAnswer={(answer) => void answerConflict(file, answer)} />
          ))}
        </ul>
      )}
    </div>
  )
}

function SheetsMark({ lifted }: { lifted: boolean }) {
  const sheet = 'bg-sheet rounded-inline absolute inset-0 shadow-md transition-transform duration-base ease-out motion-reduce:transition-none'
  return (
    <span aria-hidden className="relative h-14 w-11">
      <span className={cn(sheet, lifted ? '-translate-x-4 -rotate-12' : '-translate-x-2 -rotate-6')} />
      <span className={cn(sheet, lifted ? 'translate-x-4 rotate-12' : 'translate-x-2 rotate-6')} />
      <span className={cn(sheet, 'flex items-center justify-center', lifted && '-translate-y-1.5')}>
        <ArrowDown className={cn('size-5 transition-transform duration-base', lifted && 'translate-y-1')} />
      </span>
    </span>
  )
}

function DroppedFile({ file, onAnswer }: { file: Dropped; onAnswer: (answer: NameConflictResolution) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const { outcome } = file
  return (
    <li className="animate-in fade-in slide-in-from-top-1 flex items-start gap-3 px-3 py-2.5 text-sm duration-base motion-reduce:animate-none" data-state={outcome.state}>
      <FileSheet name={file.name} state={outcome.state} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-medium" title={file.name}>
          {file.name}
        </span>
        <span className="text-muted-foreground text-xs">
          <span className={cn('inline-block max-w-full', outcome.state === 'filed' && 'text-foreground')}>{t(`fileDrop.state.${outcome.state}`)}</span>
          {` · ${file.folder} · ${formatBytes(file.size, locale)}`}
        </span>
        <Arrival>{outcome.state === 'refused' && <p className="text-destructive text-xs break-words">{outcome.words ?? t('fileDrop.failed')}</p>}</Arrival>
        <Arrival>
          {outcome.state === 'conflict' && (
            <div className="flex flex-col gap-2 pt-1">
              <span>{t('fileDrop.conflict', { name: outcome.conflict.existingName })}</span>
              <span className="flex flex-wrap gap-1">
                {(outcome.conflict.choices ?? (['keep_both', 'replace', 'skip'] as const)).map((answer) => (
                  <Button key={answer} data-testid={`file-drop-${answer}`} size="sm" variant={answer === 'skip' ? 'ghost' : 'secondary'} onClick={() => onAnswer(answer)}>
                    {t(`fileDrop.answer.${answer}`)}
                  </Button>
                ))}
              </span>
            </div>
          )}
        </Arrival>
      </div>
    </li>
  )
}

function FileSheet({ name, state }: { name: string; state: Dropped['outcome']['state'] }) {
  const ending = name.includes('.') ? name.split('.').pop()?.slice(0, 4).toUpperCase() : ''
  const sign = 'absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full shadow-sm animate-in zoom-in-75 duration-quick motion-reduce:animate-none'
  return (
    <span aria-hidden className={cn('bg-sheet rounded-inline relative flex h-11 w-8.5 shrink-0 items-center justify-center shadow-sm', state === 'skipped' && 'opacity-50')}>
      <span className="text-muted-foreground text-[11px] font-medium">{ending}</span>
      {state === 'sending' && (
        <span className={cn(sign, 'bg-sheet')}>
          <Spinner className="size-3" />
        </span>
      )}
      {state === 'filed' && (
        <span className={cn(sign, 'bg-foreground text-background')}>
          <Check className="size-3" strokeWidth={3} />
        </span>
      )}
    </span>
  )
}
