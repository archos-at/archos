'use client'

import { useMemo, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { FolderCreateContext, FolderPickerSheet, NameConflictDialog, sortedFolderDestinations, useSaveFolders } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatBytes } from '@/lib/format'
import type { AskingKeep, FolderAlike, HeavyCopy } from '../hooks/use-keep'
import { lastStep } from '../lib/address'
import type { ChosenFolder } from '../lib/keeping'

/** What copying may have to ask: into which folder, whether so much is meant, and what to do about a name that is taken. */
export function KeepQuestions({ projectId, asked }: { projectId: string; asked: AskingKeep }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      <NameConflictDialog prompt={asked.conflicts} />
      <WhileOpen value={asked.alike}>{(alike, open) => <AlikeQuestion alike={alike} open={open} />}</WhileOpen>
      <WhileOpen value={asked.heavy}>{(copy, open) => <HeavyQuestion copy={copy} open={open} />}</WhileOpen>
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

function AlikeQuestion({ alike: { onServer, inProject, answer }, open }: { alike: FolderAlike; open: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && answer(null)}>
      <DialogContent data-testid="folder-alike">
        <DialogHeader>
          <DialogTitle>{t('place.alike.title', { folder: inProject })}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{t('place.alike.description', { name: onServer })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => answer('new')} data-attr="folder-alike-new" data-testid="folder-alike-new">
            {t('place.alike.new', { name: onServer })}
          </Button>
          <Button type="button" onClick={() => answer('existing')} data-attr="folder-alike-existing" data-testid="folder-alike-existing">
            {t('place.alike.existing')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HeavyQuestion({ copy: { files, bytes, alreadyThere, folder, answer }, open }: { copy: HeavyCopy; open: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const size = formatBytes(bytes, locale)
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && answer(false)}
      tone="default"
      title={t('place.heavy.title', { formatted: count(files) })}
      description={[folder ? t('place.heavy.folder', { name: lastStep(folder), size }) : t('place.heavy.files', { size }), alreadyThere > 0 && t('place.heavy.alreadyThere', { count: alreadyThere }), t('place.heavy.goesOn')].filter(Boolean).join(' ')}
      confirmLabel={t('place.heavy.confirm')}
      cancelLabel={t('place.cancel')}
      onConfirm={() => answer(true)}
      confirmTestId="heavy-copy-confirm"
    />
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
