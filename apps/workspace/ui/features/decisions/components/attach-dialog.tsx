'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Check, FileText, NotebookText, Upload } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { useDocumentUpload } from '@/features/documents'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { searchDocuments, type PickableDocument } from '@/lib/documents/pick-client'
import { cn } from '@/lib/utils'
import { useAppConfig } from '@/shared/context'
import { STANDS_STILL } from './decision-window'

export interface Attachable {
  id: string
  name: string
  isPage: boolean
}

export const DocumentGlyph = ({ isPage, className }: { isPage: boolean; className?: string }): JSX.Element => {
  const Glyph = isPage ? NotebookText : FileText
  return <Glyph className={cn('text-muted-foreground size-4 shrink-0', className)} aria-hidden />
}

/** One press on a name attaches it. What is not in the project yet is uploaded there first. */
export function AttachDialog({
  open,
  projectId,
  collectionName,
  holding,
  busy = false,
  refused = null,
  onPick,
  onClose,
}: {
  open: boolean
  projectId: string
  collectionName: string | undefined
  /** What lies with the decision already. */
  holding: ReadonlySet<string>
  busy?: boolean
  refused?: string | null
  onPick: (picked: Attachable[]) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { fileUpload } = useAppConfig()
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const { found, failed } = useProjectDocuments(projectId, typed)
  const { uploadFiles, isUploading, error, clearError } = useDocumentUpload({
    projectId,
    collectionName,
    onStored: (stored) => onPick(stored.map(({ documentId, fileName }) => ({ id: documentId, name: fileName, isPage: false }))),
  })
  const waits = busy || isUploading
  const wrong = refused ? t(`refused.${refused}`) : error
  return (
    <Dialog open={open} onOpenChange={(stays) => !stays && onClose()}>
      <DialogContent className={cn('flex flex-col gap-3 sm:max-w-md', STANDS_STILL)} data-testid="decision-attach">
        <DialogTitle className="pr-10 text-base leading-snug">{t('attach.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('attach.search')}</DialogDescription>
        <Command shouldFilter={false} loop label={t('attach.title')} className="h-auto rounded-control bg-transparent">
          <CommandInput value={typed} onValueChange={setTyped} busy={found === null && !failed} placeholder={t('attach.search')} aria-label={t('attach.search')} data-testid="decision-attach-search" />
          <CommandList className="h-[min(20rem,45dvh)] max-h-none">
            {(found ?? []).map((document) => (
              <CommandItem
                key={document.id}
                value={document.id}
                disabled={waits || holding.has(document.id)}
                onSelect={() => onPick([document])}
                className="pointer-coarse:min-h-11"
                data-attr="decision-attach-document"
                data-testid="decision-attach-document"
              >
                <DocumentGlyph isPage={document.isPage} />
                <span className="min-w-0 flex-1 truncate">{document.name}</span>
                {document.folder && <span className="text-muted-foreground max-w-2/5 shrink-0 truncate text-xs">{document.folder}</span>}
                {holding.has(document.id) && <Check className="text-muted-foreground size-4" role="img" aria-label={t('attach.holding')} />}
              </CommandItem>
            ))}
          </CommandList>
          <p role="status" className={failed || found?.length === 0 ? 'text-muted-foreground px-3 pb-3 text-sm' : 'sr-only'}>
            {failed ? t('attach.failed') : found?.length === 0 ? t(typed.trim() ? 'attach.nothingFound' : 'attach.nothingThere') : ''}
          </p>
        </Command>
        <Arrival>{wrong && <FieldError>{wrong}</FieldError>}</Arrival>
        <input
          ref={input}
          type="file"
          multiple
          accept={fileUpload.acceptedTypes}
          className="hidden"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            clearError()
            if (files.length > 0) void uploadFiles(files)
          }}
          data-testid="decision-attach-input"
        />
        <BusyButton type="button" variant="secondary" size="sm" className="self-start" icon={<Upload className="size-4" aria-hidden />} busy={waits} busyLabel={t(isUploading ? 'attach.uploading' : 'saving')} onClick={() => input.current?.click()} data-attr="decision-attach-upload" data-testid="decision-attach-upload">
          {t('attach.upload')}
        </BusyButton>
      </DialogContent>
    </Dialog>
  )
}

function useProjectDocuments(projectId: string, typed: string): { found: PickableDocument[] | null; failed: boolean } {
  const query = useDebouncedValue(typed, 200)
  const [found, setFound] = useState<PickableDocument[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    searchDocuments(projectId, 'project', query, controller.signal)
      .then((documents) => {
        setFound(documents)
        setFailed(false)
      })
      .catch(() => !controller.signal.aborted && setFailed(true))
    return () => controller.abort()
  }, [projectId, query])
  return { found, failed }
}
