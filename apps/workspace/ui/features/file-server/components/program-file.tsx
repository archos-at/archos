'use client'

import type { JSX } from 'react'
import { Download } from 'lucide-react'
import type { ServerEntry } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FileExtChip } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { CLAUSE_JOIN, formatBytes, formatDate } from '@/lib/format'
import { lastStep } from '../lib/address'
import type { Standing } from '../lib/keeping'
import { readsHere } from '../lib/shown'
import { ServerFileText } from './server-file-text'
import { StandingAction } from './standing-action'

export interface ProgramFileProps {
  projectId: string
  path: string
  open: boolean
  entry: ServerEntry | null
  standing: Standing | null
  /** The words a link pointed at. */
  passage: string | null
  onDownload: () => void
  onClose: () => void
}

/** What a link to a file for another program leads to: the words it was quoted for, and the ways to the file. */
export function ProgramFile({ projectId, path, open, entry, standing, passage, onDownload, onClose }: ProgramFileProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const name = lastStep(path)
  const facts = [entry && formatBytes(entry.size, locale), entry?.modified && formatDate(entry.modified, locale)].filter(Boolean).join(CLAUSE_JOIN)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="server-program-file">
        <DialogHeader>
          <DialogTitle className="flex min-w-0 items-center gap-2.5 pr-6 leading-snug [overflow-wrap:anywhere]">
            <FileExtChip filename={name} size="sm" />
            {name}
          </DialogTitle>
          <DialogDescription className="tabular-nums">{facts || t('place.programFile')}</DialogDescription>
        </DialogHeader>
        {passage && (
          <blockquote className="border-l-2 pl-3 text-sm text-pretty [overflow-wrap:anywhere]" data-testid="server-program-file-passage">
            {passage}
          </blockquote>
        )}
        {readsHere(path) && <ServerFileText projectId={projectId} path={path} />}
        <DialogFooter>
          {standing && <StandingAction projectId={projectId} name={name} standing={standing} />}
          <Button type="button" size="sm" onClick={onDownload} data-attr="server-program-file-download">
            <Download aria-hidden />
            {t('place.download')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
