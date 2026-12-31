'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink } from '@/lib/file-server/wire'
import type { Linking } from '../hooks/use-linking'
import { pathSteps } from '../lib/address'
import { chosenProject, isSearched, openFolders, type Choices, type ExistingProject, type ProjectChoice } from '../lib/matching'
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
  onChoose: (folder: FolderToLink, project: ProjectChoice | null) => void
  onOpen: (folder: FolderToLink) => void
}

export function OpenFolders({ folders, sharedFolders, query, choices, projects, failed, onChoose, onOpen }: OpenFoldersProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [shown, setShown] = useState(SHOWN_AT_ONCE)
  const [now] = useState(() => Date.now())
  const matching = (some: readonly FolderToLink[]): FolderToLink[] => some.filter((folder) => isSearched(folder, choices, query))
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
          onChoose={(project) => onChoose(folder, project)}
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
        <Section title={t(offered ? 'matching.latelyTitle' : 'matching.othersTitle')} alone={!offered && suggested.length === 0}>{rows(offered ? lately : rest.slice(0, left))}</Section>
      )}
      {offered && rest.length > 0 && (
        <Section title={t('matching.olderTitle')}>{rows(rest.slice(0, left))}</Section>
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
  /** The only group of the list, which the tab above it already names. */
  alone?: boolean
  children: ReactNode
}

const Section = ({ title, alone = false, children }: SectionProps): JSX.Element => (
  <section aria-label={title} className="flex flex-col gap-2">
    {!alone && <h3 className="text-sm font-medium">{title}</h3>}
    {children}
  </section>
)
