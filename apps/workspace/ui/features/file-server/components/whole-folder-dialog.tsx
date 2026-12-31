'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { usePeopleWithAccess } from '../hooks/use-people-with-access'
import type { AskingWholeFolder, WholeFolder } from '../hooks/use-whole-folder'
import { lastStep } from '../lib/address'

const FOLDERS_NAMED = 3

export const WholeFolderDialog = ({ asking: { asked, answer } }: { asking: AskingWholeFolder }): JSX.Element => (
  <WhileOpen value={asked}>{(about, open) => <Question about={about} open={open} onAnswer={answer} />}</WhileOpen>
)

function Question({ about: { folder, project, held }, open, onAnswer }: { about: WholeFolder; open: boolean; onAnswer: AskingWholeFolder['answer'] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const listed = (names: readonly string[]): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
  const name = lastStep(folder)
  const examples = held.names.slice(0, FOLDERS_NAMED).map((one) => t('whole.quoted', { name: one }))
  const opens = { count: held.folders, formatted: count(held.folders), examples: listed(examples) }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onAnswer('leave')}
      tone="warning"
      title={t('whole.title', { folder: name })}
      description={t(examples.length > 0 ? 'whole.holds' : 'whole.holdsMany', opens)}
      confirmLabel={t('whole.confirm')}
      cancelLabel={t('whole.cancel')}
      onConfirm={() => onAnswer('open')}
      confirmTestId="server-folder-whole-confirm"
    >
      <div className="flex flex-col items-start gap-2" data-testid="server-folder-whole">
        <p>
          {held.files === null ? t('whole.opens', { project: project.name }) : t('whole.opensFiles', { project: project.name, count: held.files, formatted: count(held.files) })} {project.isNew ? t('matching.whoSees', { count: 1 }) : <People projectId={project.id} />}
        </p>
        <Button type="button" variant="inline" className="touch-target text-left" onClick={() => onAnswer('look-inside')} data-attr="server-folder-whole-inside" data-testid="server-folder-whole-inside">
          {t('whole.lookInside')}
        </Button>
      </div>
    </ConfirmDialog>
  )
}

function People({ projectId }: { projectId: string }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const people = usePeopleWithAccess(projectId)
  return people && <span data-testid="server-folder-whole-people">{t('whole.people', { ...people, formatted: count(people.count) })}</span>
}
