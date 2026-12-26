'use client'

import { useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { renameDecisionFolder } from '@/lib/project-decisions/client'
import { MAX_DECISION_FOLDER, type DecisionFolder } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { isFolderName, sizeOf } from '../lib/folders'
import { DecisionWindow } from './decision-window'
import { SentenceField } from './form-rows'

const sameName = (a: string, b: string): boolean => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de')

/** A name another folder has already joins the two, and says so before it does. */
export function RenameFolderDialog({
  open,
  projectId,
  folder,
  folders,
  readAgain,
  onRenamed,
  onClose,
}: {
  open: boolean
  projectId: string
  folder: DecisionFolder
  folders: readonly DecisionFolder[]
  readAgain: () => Promise<void>
  onRenamed: (name: string) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const [typed, setTyped] = useState(folder.name)
  const name = typed.trim()
  const joined = folders.find((other) => other.name !== folder.name && sameName(other.name, name))
  const fits = name === '' || isFolderName(name)
  const ready = name !== '' && name !== folder.name && fits
  const save = async (): Promise<void> => {
    if (!ready || busy) return
    const moved = await run(() => renameDecisionFolder(projectId, { from: folder.name, to: joined?.name ?? name, ...(joined && { join: true }) }))
    if (moved === null) return
    await readAgain()
    onRenamed(joined?.name ?? name)
    onClose()
  }
  return (
    <DecisionWindow open={open} testId="decision-folder-name" title={t('folders.renameTitle')} save={t(joined ? 'folders.join' : 'correct.save')} busy={busy} refused={refused} dirty={ready} ready={ready} onSave={() => void save()} onClose={onClose}>
      <SentenceField label={t('folders.renameTitle')} value={typed} maxLength={MAX_DECISION_FOLDER} onChange={setTyped} onSubmit={() => void save()} testId="decision-folder-name-field" />
      <p className="text-muted-foreground min-h-10 pt-4 text-sm" role="status">
        {fits ? joined && t('folders.joins', { name: joined.name, count: sizeOf(folder) + folder.replaced }) : t('folders.badName')}
      </p>
    </DecisionWindow>
  )
}
