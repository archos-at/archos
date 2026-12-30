'use client'

import { useMemo, type JSX } from 'react'
import { WhileOpen } from '@/components/ui/while-open'
import { FolderCreateContext, FolderPickerSheet, NameConflictDialog, sortedFolderDestinations, useSaveFolders } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { AskingKeep } from '../hooks/use-keep'
import { lastStep } from '../lib/address'
import type { ChosenFolder } from '../lib/keeping'

/** What copying may have to ask: into which folder, and what to do about a name that is taken. */
export function KeepQuestions({ projectId, asked }: { projectId: string; asked: AskingKeep }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      <NameConflictDialog prompt={asked.conflicts} />
      <WhileOpen value={asked.choosing}>
        {(entries, open) => (
          <FolderChoice
            projectId={projectId}
            title={t('place.pickTitle', { count: entries.length, name: lastStep(entries[0].path) })}
            open={open}
            onClose={asked.stopChoosing}
            onPick={(into) => {
              asked.stopChoosing()
              void asked.keep(entries, into)
            }}
          />
        )}
      </WhileOpen>
    </>
  )
}

interface FolderChoiceProps {
  projectId: string
  title: string
  open: boolean
  onClose: () => void
  onPick: (into: ChosenFolder) => void
}

function FolderChoice({ projectId, title, open, onClose, onPick }: FolderChoiceProps): JSX.Element {
  const { folders, rootAccess, status, create } = useSaveFolders({ kind: 'project', projectId }, open)
  const mayWriteIn = useMemo(() => {
    const writable = new Set(folders.filter(({ access }) => access !== 'read').map(({ id }) => id))
    return (folderId: string | null): boolean => (folderId === null ? rootAccess === 'write' : writable.has(folderId))
  }, [folders, rootAccess])
  const creating = useMemo(
    () => ({
      mayCreateIn: mayWriteIn,
      create: async (name: string, parentId: string | null) => {
        const made = await create(name, parentId)
        return made.ok ? made.folder : null
      },
    }),
    [create, mayWriteIn]
  )
  return (
    <FolderCreateContext.Provider value={status === 'ready' ? creating : null}>
      <FolderPickerSheet
        open={open}
        onOpenChange={(next) => !next && onClose()}
        title={title}
        failed={status === 'failed'}
        pending={status === 'loading'}
        destinations={sortedFolderDestinations(folders)}
        canPick={mayWriteIn}
        onPick={(folderId, label) => onPick({ folderId, label })}
      />
    </FolderCreateContext.Provider>
  )
}
