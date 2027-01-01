'use client'

import { useState, type JSX } from 'react'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SuggestionActions, SuggestionButton, SuggestionPanel, SuggestionPanelLine } from '@/components/ui/suggestion-panel'
import { WhileOpen } from '@/components/ui/while-open'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { NewerOnServer } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatDate } from '@/lib/format'
import { folderOf, lastStep, stepsBelowMount } from '../lib/address'
import { updateCopies } from '../lib/update-copies'

export interface OlderCopiesProps {
  projectId: string
  newer: readonly NewerOnServer[]
  onUpdated: (documentIds: ReadonlySet<string>) => void
}

/** One line for all copies the server has moved on from, and one press to bring them up to date. */
export function OlderCopies({ projectId, newer, onUpdated }: OlderCopiesProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [open, setOpen] = useState<readonly NewerOnServer[] | null>(null)
  return (
    <>
      <SuggestionPanel className="mb-3" data-testid="older-copies">
        <SuggestionPanelLine>
          <RefreshCw className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{newer.length === 1 && newer[0].isNextIndex ? t('outdated.lineNext', { name: newer[0].name, next: lastStep(newer[0].path) }) : t('outdated.line', { count: newer.length, name: newer[0].name })}</p>
          <SuggestionActions>
            <SuggestionButton variant="secondary" onClick={() => setOpen(newer)} data-attr="older-copies-open" data-testid="older-copies-open">
              {t('outdated.open')}
            </SuggestionButton>
          </SuggestionActions>
        </SuggestionPanelLine>
      </SuggestionPanel>
      <WhileOpen value={open}>{(listed, shown) => <UpdateDialog projectId={projectId} newer={listed} onUpdated={onUpdated} open={shown} onClose={() => setOpen(null)} />}</WhileOpen>
    </>
  )
}

interface UpdateDialogProps extends OlderCopiesProps {
  open: boolean
  onClose: () => void
}

function UpdateDialog({ projectId, newer, onUpdated, open, onClose }: UpdateDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const chosen = newer.filter(({ documentId }) => !left.has(documentId))
  const toggle = (documentId: string): void => {
    const next = new Set(left)
    if (!next.delete(documentId)) next.add(documentId)
    setLeft(next)
  }
  const update = async (): Promise<void> => {
    setBusy(true)
    const { updated, failed } = await updateCopies(projectId, chosen)
    if (updated > 0) {
      const missed = new Set(failed.map(({ path }) => path))
      onUpdated(new Set(chosen.filter(({ path, changed }) => !missed.has(path) && !(changed && missed.has(changed))).map(({ documentId }) => documentId)))
      toast.success(t('outdated.done', { count: updated }))
      notifyDocumentsChanged()
    }
    if (failed.length > 0) toast.error(t('place.keptFailed', { count: failed.length, name: failed[0].name }))
    setBusy(false)
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)_auto]" data-testid="older-copies-dialog">
        <DialogHeader>
          <DialogTitle>{t('outdated.title')}</DialogTitle>
          <DialogDescription>{t('outdated.description')}</DialogDescription>
        </DialogHeader>
        <ul className="-mx-2 max-h-[50dvh] overflow-y-auto overscroll-contain">
          {newer.map(({ documentId, name, path, modified, isNextIndex, changed }) => (
            <li key={documentId}>
              <label className="hover:bg-hover rounded-control flex min-h-12 cursor-pointer items-start gap-3 px-2 py-2">
                <Checkbox className="mt-0.5" checked={!left.has(documentId)} disabled={busy} onCheckedChange={() => toggle(documentId)} data-testid="older-copy" />
                <span className="min-w-0">
                  <span className="text-name block [overflow-wrap:anywhere]">{isNextIndex ? t(changed ? 'outdated.both' : 'outdated.next', { name, next: lastStep(path) }) : name}</span>
                  <span className="text-meta text-muted-foreground block [overflow-wrap:anywhere]">
                    {[t('outdated.from', { modified: formatDate(modified, locale) }), stepsBelowMount(folderOf(path)).join(' / ')].join(CLAUSE_JOIN)}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-attr="older-copies-cancel">
            {t('place.cancel')}
          </Button>
          <BusyButton type="button" busy={busy} blocked={chosen.length === 0} busyLabel={t('origin.taking')} onClick={() => void update()} data-attr="older-copies-update" data-testid="older-copies-update">
            {t('outdated.update', { count: chosen.length })}
          </BusyButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
