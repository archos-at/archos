'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowRight, ChevronRight, Folder, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE, ROW_REVEAL } from '@/components/ui/row-hairline'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { lastStep } from '../lib/address'
import type { LinkFailure } from '../hooks/use-linking'
import type { ExistingProject, ProjectChoice } from '../lib/matching'
import { ProjectPicker } from './project-picker'

/** The folder and its project share one line, so that a row reads as one sentence. */
const ROW = cn(ROW_HAIRLINE, 'group/row grid gap-x-6 gap-y-1 py-2.5 [--row-text:1.875rem] @xl:grid-cols-2 @xl:items-start @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')

interface FolderSideProps {
  children: ReactNode
  facts: ReactNode
}

const FolderSide = ({ children, facts }: FolderSideProps): JSX.Element => (
  <div className="flex min-w-0 items-start gap-3">
    <Folder className="text-muted-foreground mt-px size-[18px] shrink-0" strokeWidth={1.6} aria-hidden />
    <div className="min-w-0">
      {children}
      {facts}
    </div>
  </div>
)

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
  const facts = [
    within,
    folder.modified && t('matching.changed', { when: formatRelativeTime(folder.modified, locale) }),
  ].filter(Boolean)
  return (
    <li className={ROW} data-testid="file-server-folder" data-folder={folder.folder}>
      <FolderSide
        facts={
          <>
            {facts.length > 0 && <p className="text-meta text-muted-foreground truncate tabular-nums">{facts.join(CLAUSE_JOIN)}</p>}
            {failed && (
              <p role="alert" className="arrives text-meta text-destructive">
                {t(`matching.failed.${failed}`)}
              </p>
            )}
          </>
        }
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('matching.openFolder', { name: folder.name })}
          className={cn('text-name touch-target rounded-inline flex max-w-full items-center gap-1 text-left underline-offset-[3px] hover:underline', FOCUS_RING)}
          data-attr="file-server-folder-open"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{folder.name}</span>
          <ChevronRight className={cn('text-muted-foreground size-3.5 shrink-0', ROW_REVEAL)} aria-hidden />
        </button>
      </FolderSide>
      <div className="flex min-w-0 @max-xl:pl-5 @xl:-my-1.5">
        <ProjectPicker folder={folder} chosen={chosen} projects={projects} onChoose={onChoose} />
      </div>
    </li>
  )
}

interface LinkedRowProps {
  link: FileServerView['links'][number]
  /** Whether a row says which shared folder it lies in. */
  told: boolean
  onUnlink: () => void
}

export function LinkedRow({ link, told, onUnlink }: LinkedRowProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const name = lastStep(link.folder)
  const above = link.folder.slice(0, -name.length - 1)
  return (
    <li className={ROW} data-testid="file-server-link">
      <FolderSide facts={told && above && <p className="text-meta text-muted-foreground truncate">{above}</p>}>
        <p className="text-name [overflow-wrap:anywhere]">{name}</p>
      </FolderSide>
      <div className="flex min-w-0 items-center gap-2 @max-xl:pl-7.5 @xl:items-start">
        <ArrowRight className="text-muted-foreground size-3.5 shrink-0 @xl:mt-[3px]" aria-hidden />
        <p className="text-name min-w-0 flex-1 [overflow-wrap:anywhere]">{link.projectName}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn('text-muted-foreground -my-1.5 shrink-0 @max-xl:-mr-2 @max-xl:px-2 @xl:-mr-3.5', ROW_REVEAL)}
          onClick={onUnlink}
          aria-label={t('matching.unlink', { folder: name, project: link.projectName })}
          data-attr="file-server-folder-unlink"
          data-testid="file-server-folder-unlink"
        >
          <X className="@xl:hidden" aria-hidden />
          <span className="@max-xl:hidden">{t('place.unlinkConfirm')}</span>
        </Button>
      </div>
    </li>
  )
}
