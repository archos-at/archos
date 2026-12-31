'use client'

import { useRef, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { AskingWholeFolder, WholeFolder } from '../hooks/use-whole-folder'
import { lastStep } from '../lib/address'

export const WholeFolderDialog = ({ asking: { asked, answer } }: { asking: AskingWholeFolder }): JSX.Element => (
  <WhileOpen value={asked}>{(about, open) => <Question about={about} open={open} onAnswer={answer} />}</WhileOpen>
)

function Question({ about: { folder, project, held }, open, onAnswer }: { about: WholeFolder; open: boolean; onAnswer: AskingWholeFolder['answer'] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const safe = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onAnswer('leave')}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          safe.current?.focus()
        }}
        data-testid="server-folder-whole"
      >
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug text-balance [overflow-wrap:anywhere]">{t('whole.title', { folder: lastStep(folder) })}</DialogTitle>
          <DialogDescription className="text-pretty [overflow-wrap:anywhere]">
            {held.files === null ? t('whole.opens', { project: project.name }) : t('whole.opensFiles', { project: project.name, count: held.files, formatted: count(held.files) })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onAnswer('open')} data-attr="server-folder-whole-confirm" data-testid="server-folder-whole-confirm">
            {t('whole.confirm')}
          </Button>
          <Button ref={safe} type="button" onClick={() => onAnswer('look-inside')} data-attr="server-folder-whole-inside" data-testid="server-folder-whole-inside">
            {t('whole.lookInside')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
