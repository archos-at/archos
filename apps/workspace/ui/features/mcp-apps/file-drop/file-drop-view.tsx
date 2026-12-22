'use client'

import { useId, useMemo, useRef, useState, type DragEvent } from 'react'
import { Check, FileText, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { NameConflictResolution } from '@/lib/documents/name-conflict-wire'
import { cn } from '@/lib/utils'
import { tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { folderChoicesOf, projectOfInput, type FolderChoice } from './folders-of-result'
import { fileStaged, sendFile, type Filed, type Shelf } from './send-file'

interface Dropped {
  key: number
  name: string
  shelf: Shelf
  folder: string
  outcome: Filed | { state: 'sending' } | { state: 'skipped' }
}

export function FileDropView({ app, input, result }: Pick<ViewProps, 'app' | 'input' | 'result'>) {
  const t = useTranslations(mcpAppsCopy)
  const choices = useMemo(() => (result ? folderChoicesOf(result) : null), [result])
  const projectId = projectOfInput(input)
  if (!result) return <Waiting />
  if (!choices || !projectId) return <Unreadable />
  if (choices.length === 0) return <Notice testId="file-drop-read-only">{t('fileDrop.readOnly')}</Notice>
  return <DropZone app={app} projectId={projectId} choices={choices} />
}

function DropZone({ app, projectId, choices }: { app: ViewProps['app']; projectId: string; choices: FolderChoice[] }) {
  const t = useTranslations(mcpAppsCopy)
  const folderField = useId()
  const [folderId, setFolderId] = useState(choices[0]?.id ?? null)
  const [dropped, setDropped] = useState<Dropped[]>([])
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const line = useRef(Promise.resolve())
  const count = useRef(0)
  const filed = useRef(new Map<number, string>())
  const pathOf = (id: string | null) => choices.find((choice) => choice.id === id)?.path || t('fileDrop.projectRoot')

  const settle = (key: number, name: string, folder: string, outcome: Dropped['outcome']) => {
    setDropped((held) => held.map((one) => (one.key === key ? { ...one, outcome } : one)))
    if (outcome.state !== 'filed') return
    filed.current.set(key, `"${name}"${outcome.documentId ? ` (document ${outcome.documentId})` : ''} into ${folder}`)
    void tellAssistant(app, `The person filed from their computer: ${[...filed.current.values()].join('; ')}.`)
  }

  const take = (files: readonly File[]) => {
    const shelf = { projectId, folderId }
    const folder = pathOf(folderId)
    const taken = files.map((file) => ({ file, key: (count.current += 1) }))
    setDropped((held) => [...held, ...taken.map(({ file, key }) => ({ key, name: file.name, shelf, folder, outcome: { state: 'sending' as const } }))])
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

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    take([...event.dataTransfer.files])
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={folderField} className="text-sm font-medium">
          {t('fileDrop.folder')}
        </label>
        <select
          id={folderField}
          value={folderId ?? ''}
          onChange={(event) => setFolderId(event.target.value || null)}
          className="bg-card focus-visible:ring-ring h-9 min-w-0 flex-1 rounded-sm border px-2 text-sm outline-none focus-visible:ring-2 pointer-coarse:h-11"
        >
          {choices.map((choice) => (
            <option key={choice.id ?? ''} value={choice.id ?? ''}>
              {choice.path || t('fileDrop.projectRoot')}
            </option>
          ))}
        </select>
      </div>
      <div
        data-testid="file-drop-zone"
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn('border-border flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center transition-colors duration-quick', over && 'bg-hover border-foreground/40')}
      >
        <Upload aria-hidden className="text-muted-foreground size-5" />
        <p className="text-sm">{t('fileDrop.drop', { folder: pathOf(folderId) })}</p>
        <Button variant="secondary" size="sm" data-testid="file-drop-choose" onClick={() => picker.current?.click()}>
          {t('fileDrop.choose')}
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label={t('fileDrop.choose')}
          onChange={(event) => {
            take([...(event.target.files ?? [])])
            event.target.value = ''
          }}
        />
      </div>
      {dropped.length > 0 && (
        <ul className="divide-border flex flex-col divide-y" data-testid="file-drop-files" aria-live="polite">
          {dropped.map((file) => (
            <DroppedFile key={file.key} file={file} onAnswer={(answer) => void answerConflict(file, answer)} />
          ))}
        </ul>
      )}
    </div>
  )
}

function DroppedFile({ file, onAnswer }: { file: Dropped; onAnswer: (answer: NameConflictResolution) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { outcome } = file
  return (
    <li className="flex flex-col gap-2 py-2 text-sm" data-state={outcome.state}>
      <div className="flex items-center gap-2">
        {outcome.state === 'sending' ? <Spinner className="size-4" /> : outcome.state === 'filed' ? <Check aria-hidden className="size-4 shrink-0" /> : <FileText aria-hidden className="text-muted-foreground size-4 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{file.name}</span>
        <span className="text-muted-foreground shrink-0 text-xs">{t(`fileDrop.state.${outcome.state}`)}</span>
      </div>
      {outcome.state === 'refused' && <p className="text-destructive pl-6 text-xs break-words">{outcome.words ?? t('fileDrop.failed')}</p>}
      {outcome.state === 'conflict' && (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          <span className="text-xs">{t('fileDrop.conflict', { name: outcome.conflict.existingName })}</span>
          {(outcome.conflict.choices ?? (['replace', 'keep_both', 'skip'] as const)).map((answer) => (
            <Button key={answer} data-testid={`file-drop-${answer}`} size="sm" variant={answer === 'skip' ? 'ghost' : 'secondary'} onClick={() => onAnswer(answer)}>
              {t(`fileDrop.answer.${answer}`)}
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}
