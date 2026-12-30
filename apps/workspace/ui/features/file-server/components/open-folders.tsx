'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink } from '@/lib/file-server/wire'
import { cn } from '@/lib/utils'
import { matchesEveryWord } from '@/shared/utils/every-word'
import type { Linking } from '../hooks/use-linking'
import { pathSteps } from '../lib/address'
import { chosenProject, isExisting, openFolders, projectFrom, type Choices, type ExistingProject, type ProjectChoice } from '../lib/matching'
import { MatchingRow } from './matching-row'

const SHOWN_AT_ONCE = 200
const WORTH_AN_OFFER = 3

/** Where a folder lies. The shared folder itself is only said where there are several. */
const wayAbove = (path: string, several: boolean): string | null => pathSteps(path).slice(several ? 0 : 1, -1).join(' / ') || null

export interface OpenFoldersProps {
  folders: readonly FolderToLink[]
  /** With more than one shared folder a row says which it lies in. */
  sharedFolders: number
  query: string
  choices: Choices
  projects: readonly ExistingProject[]
  failed: Linking['failed']
  onChoose: (folders: readonly FolderToLink[], choice: (folder: FolderToLink) => ProjectChoice | null | undefined) => void
  onOpen: (folder: FolderToLink) => void
}

export function OpenFolders({ folders, sharedFolders, query, choices, projects, failed, onChoose, onOpen }: OpenFoldersProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [shown, setShown] = useState(SHOWN_AT_ONCE)
  const [now] = useState(() => Date.now())
  const matching = (some: readonly FolderToLink[]): FolderToLink[] => some.filter((folder) => matchesEveryWord([folder.folder, chosenProject(folder, choices)?.name], query))
  const open = openFolders(folders, now)
  const [suggested, others] = [matching(open.suggested), matching(open.others)]
  const sorting = query.trim() ? matching(open.sorting) : []
  if (suggested.length + others.length + sorting.length === 0) {
    return (
      <p className="text-muted-foreground py-6 text-sm" role="status" data-testid="file-server-matching-empty">
        {t(query.trim() ? 'matching.empty.search' : folders.length === 0 ? 'matching.empty.folder' : 'matching.empty.open')}
      </p>
    )
  }
  const rows = (some: readonly FolderToLink[]): JSX.Element => (
    <ul className="flex flex-col">
      {some.map((folder) => (
        <MatchingRow
          key={folder.folder}
          folder={folder}
          within={wayAbove(folder.folder, sharedFolders > 1)}
          chosen={chosenProject(folder, choices)}
          failed={failed.get(folder.folder)}
          projects={projects}
          onChoose={(project) => onChoose([folder], () => project)}
          onOpen={() => onOpen(folder)}
        />
      ))}
    </ul>
  )
  const offered = open.lately.length >= WORTH_AN_OFFER && !query.trim()
  const lately = offered ? others.slice(0, open.lately.length) : []
  const rest = others.slice(lately.length)
  const left = Math.max(0, shown - suggested.length - lately.length)
  return (
    <div className="flex flex-col gap-8">
      {suggested.length > 0 && <Section title={t('matching.suggestedTitle')}>{rows(suggested.slice(0, shown))}</Section>}
      {others.length > 0 && (
        <Section title={t('matching.othersTitle')} said={offered ? <Offer folders={open.lately} choices={choices} onChoose={onChoose} /> : <Said>{t('matching.othersHint')}</Said>}>
          {rows(offered ? lately : rest.slice(0, left))}
        </Section>
      )}
      {offered && rest.length > 0 && (
        <section aria-label={t('matching.othersHint')} className="flex flex-col gap-2">
          <Said>{t('matching.othersHint')}</Said>
          {rows(rest.slice(0, left))}
        </section>
      )}
      {sorting.length > 0 && <Section title={t('matching.sortingTitle')}>{rows(sorting)}</Section>}
      {rest.length > left && (
        <Button type="button" variant="secondary" size="sm" className="self-center" onClick={() => setShown(shown + SHOWN_AT_ONCE)} data-attr="file-server-folders-more">
          {t('matching.more')}
        </Button>
      )}
    </div>
  )
}

interface SectionProps {
  title: string
  said?: ReactNode
  children: ReactNode
}

const Section = ({ title, said, children }: SectionProps): JSX.Element => (
  <section aria-label={title} className="flex flex-col gap-2">
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      {said}
    </div>
    {children}
  </section>
)

const Said = ({ children }: { children: ReactNode }): JSX.Element => <p className="text-muted-foreground min-w-0 text-sm text-pretty">{children}</p>

function Offer({ folders, choices, onChoose }: Pick<OpenFoldersProps, 'choices' | 'onChoose'> & { folders: readonly FolderToLink[] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const left = folders.filter((folder) => !chosenProject(folder, choices))
  const taken = folders.filter((folder) => {
    const choice = chosenProject(folder, choices)
    return choice !== null && !isExisting(choice)
  })
  const some = left.length > 0 ? left : taken
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2" data-testid="file-server-lately">
      <div className="min-w-0 flex-1 basis-60">
        <Said>{t(left.length > 0 ? 'matching.lately' : 'matching.latelyTaken', { count: some.length, formatted: count(some.length) })}</Said>
      </div>
      <Button
        type="button"
        variant={left.length > 0 ? 'secondary' : 'ghost'}
        size="sm"
        className={cn('@xl:-mt-2', left.length === 0 && 'max-sm:-ml-3.5 sm:-mr-3.5')}
        onClick={() => (left.length > 0 ? onChoose(left, projectFrom) : onChoose(taken, () => undefined))}
        data-attr="file-server-offer"
        data-testid="file-server-offer"
      >
        {t(left.length > 0 ? 'matching.latelyTake' : 'matching.latelyUndo')}
      </Button>
    </div>
  )
}
