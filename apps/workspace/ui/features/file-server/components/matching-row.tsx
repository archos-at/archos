'use client'

import type { JSX } from 'react'
import { ChevronRight, Folder, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { lastStep } from '../lib/address'
import type { LinkFailure } from '../hooks/use-linking'
import type { ExistingProject, ProjectChoice } from '../lib/matching'
import { ProjectPicker } from './project-picker'

const ROW = cn(ROW_HAIRLINE, 'flex flex-col gap-x-4 gap-y-2 py-2.5 [--row-text:1.75rem] @xl:flex-row @xl:items-center')
const PROJECT_SIDE = 'flex min-w-0 items-center gap-1 @max-xl:pl-7 @xl:w-80 @xl:shrink-0'

export interface MatchingRowProps {
  folder: FolderToLink
  /** The shared folder it lies in, where there are several. */
  within: string | null
  chosen: ProjectChoice | null
  failed: LinkFailure | undefined
  projects: readonly ExistingProject[]
  onChoose: (project: ProjectChoice | null) => void
  onOpen: () => void
}

export function MatchingRow({ folder, within, chosen, failed, projects, onChoose, onOpen }: MatchingRowProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const facts = [
    within,
    folder.files !== null && t('matching.files', { count: folder.files, formatted: count(folder.files) }),
    folder.modified && t('matching.changed', { when: formatRelativeTime(folder.modified, locale) }),
  ].filter(Boolean)
  return (
    <li className={ROW} data-testid="file-server-folder" data-folder={folder.folder}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Folder className="text-muted-foreground mt-1 size-4 shrink-0" aria-hidden />
        <div className="min-w-0">
          <button
            type="button"
            onClick={onOpen}
            aria-label={t('matching.openFolder', { name: folder.name })}
            className={cn('text-name touch-target rounded-inline inline-flex max-w-full items-center gap-1 text-left underline-offset-[3px] hover:underline', FOCUS_RING)}
            data-attr="file-server-folder-open"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{folder.name}</span>
            <ChevronRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          </button>
          {facts.length > 0 && <p className="text-meta text-muted-foreground tabular-nums">{facts.join(CLAUSE_JOIN)}</p>}
          {failed && (
            <p role="alert" className="arrives text-meta text-destructive">
              {t(`matching.failed.${failed}`)}
            </p>
          )}
        </div>
      </div>
      <div className={PROJECT_SIDE}>
        <ProjectPicker folder={folder} chosen={chosen} projects={projects} onChoose={onChoose} />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn('text-muted-foreground shrink-0', !chosen && 'invisible')}
          onClick={() => onChoose(null)}
          aria-label={t('matching.leaveOut', { folder: folder.name })}
          title={t('matching.leaveOut', { folder: folder.name })}
          data-attr="file-server-folder-skip"
          data-testid="file-server-folder-skip"
        >
          <X aria-hidden />
        </Button>
      </div>
    </li>
  )
}

export function LinkedRow({ link, busy, onUnlink }: { link: FileServerView['links'][number]; busy: boolean; onUnlink: () => void }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const name = lastStep(link.folder)
  return (
    <li className={ROW} data-testid="file-server-link">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Folder className="text-muted-foreground mt-1 size-4 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-name [overflow-wrap:anywhere]">{name}</p>
          <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{link.folder}</p>
        </div>
      </div>
      <div className={PROJECT_SIDE}>
        <p className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{link.projectName}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground shrink-0"
          onClick={onUnlink}
          loading={busy}
          aria-label={t('matching.unlink', { folder: name, project: link.projectName })}
          title={t('matching.unlink', { folder: name, project: link.projectName })}
          data-attr="file-server-folder-unlink"
          data-testid="file-server-folder-unlink"
        >
          {!busy && <X aria-hidden />}
        </Button>
      </div>
    </li>
  )
}
