'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowRight, ChevronRight, Folder, Plus, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE, ROW_REVEAL } from '@/components/ui/row-hairline'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { lastStep } from '../lib/address'
import type { LinkFailure } from '../hooks/use-linking'
import { isExisting, possibleProject, projectFrom, reasonFor, type ExistingProject, type ProjectChoice } from '../lib/matching'
import { ProjectPicker } from './project-picker'

/** The folder and its project share one line, so that a row reads as one sentence. */
const ROW = cn(ROW_HAIRLINE, 'group/row grid gap-x-6 gap-y-1 py-2.5 [--row-text:1.875rem] @xl:grid-cols-2 @xl:items-start @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')

/** What is said about a project stands under its name, as a folder's facts stand under the folder. */
const UNDER_PROJECT = 'basis-full -mt-1.5 pb-1.5 pl-[22px] @max-xl:pl-8'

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
  within: string | null
  chosen: ProjectChoice | null
  failed: LinkFailure | undefined
  projects: readonly ExistingProject[]
  recent: boolean
  onChoose: (project: ProjectChoice | null) => void
  onOpen: () => void
}

export function MatchingRow({ folder, within, chosen, failed, projects, recent, onChoose, onOpen }: MatchingRowProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const possible = chosen || failed ? null : possibleProject(folder)
  const fresh = projectFrom(folder)
  const mayBeNew = recent && !chosen && !possible && !projects.some(({ name }) => name === fresh.name)
  const because = chosen && reasonFor(folder, chosen.id)
  const facts = [
    within,
    folder.holds !== null && t('matching.holds', { count: folder.holds, formatted: count(folder.holds) }),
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
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 @max-xl:pl-5 @xl:-my-1.5">
        <ProjectPicker folder={folder} chosen={chosen} projects={projects} onChoose={onChoose} />
        {mayBeNew && (
          <Button type="button" variant="ghost" size="sm" className="gap-1.5 px-2.5" onClick={() => onChoose(fresh)} aria-label={t('matching.newProject', { name: fresh.name })} data-attr="file-server-project-make" data-testid="file-server-project-make">
            <Plus className="size-3.5!" aria-hidden />
            {t('matching.newProjectShort')}
          </Button>
        )}
        {chosen && !isExisting(chosen) && (
          <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => onChoose(null)} aria-label={t('matching.leaveOutNamed', { name: chosen.name })} title={t('matching.leaveOut')} data-attr="file-server-project-leave" data-testid="file-server-project-leave">
            <X aria-hidden />
          </Button>
        )}
        {possible && (
          <div className={UNDER_PROJECT}>
            <Button type="button" variant="inline" className="touch-target text-meta max-w-full min-w-0 text-left [overflow-wrap:anywhere]" onClick={() => onChoose(possible)} data-attr="file-server-project-possible" data-testid="file-server-project-possible">
              {t('matching.possible', { project: possible.name })}
            </Button>
          </div>
        )}
        {because && <p className={cn(UNDER_PROJECT, 'text-meta text-muted-foreground')}>{t(`matching.because.${because}`)}</p>}
        {chosen && folder.holds !== null && (
          <p role="status" className={cn(UNDER_PROJECT, 'text-meta text-muted-foreground flex items-start gap-1 text-pretty')}>
            <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
            {t('matching.holdsAll', { count: folder.holds, formatted: count(folder.holds) })}
          </p>
        )}
      </div>
    </li>
  )
}

interface LinkedRowProps {
  link: FileServerView['links'][number]
  opensToo: readonly string[]
  /** Whether a row says which shared folder it lies in. */
  told: boolean
  onUnlink: () => void
}

export function LinkedRow({ link, opensToo, told, onUnlink }: LinkedRowProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const name = lastStep(link.folder)
  const { locale } = useLocale()
  const above = link.folder.slice(0, -name.length - 1)
  const wide = opensToo.length > 0 ? t('matching.opensOthers', { project: link.projectName, others: new Intl.ListFormat(locale, { type: 'conjunction' }).format(opensToo) }) : above === '' ? t('matching.opensShare', { project: link.projectName }) : null
  return (
    <li className={ROW} data-testid="file-server-link">
      <FolderSide
        facts={
          <>
            {told && above && <p className="text-meta text-muted-foreground truncate">{above}</p>}
            {wide && (
              <p className="text-meta text-muted-foreground flex items-start gap-1 text-pretty" data-testid="file-server-link-opens">
                <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
                {wide}
              </p>
            )}
            {link.missing && (
              <p className="text-meta text-muted-foreground flex items-start gap-1">
                <TriangleAlert className="text-warning mt-0.5 size-3 shrink-0" aria-hidden />
                {t('place.missingShort')}
              </p>
            )}
          </>
        }
      >
        <p className="text-name [overflow-wrap:anywhere]">{name}</p>
      </FolderSide>
      <div className="flex min-w-0 items-center gap-2 @max-xl:pl-7.5 @xl:items-start">
        <ArrowRight className="text-muted-foreground size-3.5 shrink-0 @xl:mt-[3px]" aria-hidden />
        <p className="text-name min-w-0 flex-1 [overflow-wrap:anywhere]">{link.projectName}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn('text-muted-foreground -my-1.5 shrink-0 max-sm:-mr-2', ROW_REVEAL)}
          onClick={onUnlink}
          aria-label={t('matching.unlink', { folder: name, project: link.projectName })}
          title={t('place.unlinkConfirm')}
          data-attr="file-server-folder-unlink"
          data-testid="file-server-folder-unlink"
        >
          <X aria-hidden />
        </Button>
      </div>
    </li>
  )
}
