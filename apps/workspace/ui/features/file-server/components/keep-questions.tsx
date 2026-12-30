'use client'

import { useMemo, useRef, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { FolderCreateContext, FolderPickerSheet, NameConflictDialog, sortedFolderDestinations, useSaveFolders } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatBytes } from '@/lib/format'
import type { AskingKeep, FolderQuestion, HeavyCopy } from '../hooks/use-keep'
import { lastStep } from '../lib/address'
import type { ChosenFolder } from '../lib/keeping'

/** What copying may have to ask: into which folder, whether so much is meant, and what to do about a name that is taken. */
export function KeepQuestions({ projectId, asked }: { projectId: string; asked: AskingKeep }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <>
      <NameConflictDialog prompt={asked.conflicts} />
      <WhileOpen value={asked.folderQuestion}>{(question, open) => <WhichFolder question={question} open={open} />}</WhileOpen>
      <WhileOpen value={asked.heavy}>{(copy, open) => <HeavyQuestion copy={copy} open={open} />}</WhileOpen>
      <WhileOpen value={asked.picking}>
        {({ count, name, answer }, open) => <FolderChoice projectId={projectId} title={t('place.pickTitle', { count, name })} open={open} onClose={() => answer(null)} onPick={answer} />}
      </WhileOpen>
    </>
  )
}

function WhichFolder({ question: { onServer, newFolder, alike, answer }, open }: { question: FolderQuestion; open: boolean }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const likely = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && answer(null)}>
      <DialogContent
        className="sm:max-w-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          likely.current?.focus()
        }}
        data-testid="folder-question"
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">{alike ? t('place.alike.title', { folder: alike.path }) : t('place.alike.none', { folder: newFolder })}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{alike ? t(`place.alike.because.${alike.because}`, { name: onServer }) : t('place.alike.noneDescription', { name: onServer })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant={alike ? 'ghost' : 'secondary'} onClick={() => answer('other')} data-attr="folder-question-other" data-testid="folder-question-other">
            {t('place.otherFolder')}
          </Button>
          <Button type="button" variant={alike ? 'secondary' : 'default'} ref={alike ? undefined : likely} onClick={() => answer('new')} data-attr="folder-question-new" data-testid="folder-question-new">
            {t(alike ? 'place.alike.new' : 'place.alike.make')}
          </Button>
          {alike && (
            <Button type="button" ref={likely} onClick={() => answer('existing')} data-attr="folder-question-existing" data-testid="folder-question-existing">
              {t('place.alike.existing')}
            </Button>
          )}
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
