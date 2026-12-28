'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink } from '@/lib/file-server/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'
import type { Linking } from '../hooks/use-linking'
import { pathSteps } from '../lib/address'
import { chosenProject, isExisting, openFolders, projectFrom, type Choices, type ExistingProject, type ProjectChoice } from '../lib/matching'
import { MatchingRow } from './matching-row'

const SHOWN_AT_ONCE = 200
const WORTH_AN_OFFER = 3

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
  if (suggested.length + others.length === 0) {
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
          within={sharedFolders > 1 ? (pathSteps(folder.folder).slice(0, -1)[0] ?? null) : null}
          chosen={chosenProject(folder, choices)}
          failed={failed.get(folder.folder)}
          projects={projects}
          onChoose={(project) => onChoose([folder], () => project)}
          onOpen={() => onOpen(folder)}
        />
      ))}
    </ul>
  )
  return (
    <div className="flex flex-col gap-8">
      {suggested.length > 0 && <Section title={t('matching.suggestedTitle')}>{rows(suggested.slice(0, shown))}</Section>}
      {others.length > 0 && (
        <Section title={t('matching.othersTitle')} hint={t('matching.othersHint')}>
          {open.lately.length >= WORTH_AN_OFFER && !query.trim() && <Offer folders={open.lately} choices={choices} onChoose={onChoose} />}
          {rows(others.slice(0, Math.max(0, shown - suggested.length)))}
        </Section>
      )}
      {suggested.length + others.length > shown && (
        <Button type="button" variant="secondary" size="sm" className="self-center" onClick={() => setShown(shown + SHOWN_AT_ONCE)} data-attr="file-server-folders-more">
          {t('matching.more')}
        </Button>
      )}
    </div>
  )
}

const Section = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }): JSX.Element => (
  <section aria-label={title} className="flex flex-col gap-1">
    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <h3 className="font-medium">{title}</h3>
      {hint && <p className="text-muted-foreground">{hint}</p>}
    </div>
    {children}
  </section>
)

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
    <div className="bg-desk rounded-control my-2 flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-2 pl-4 text-sm" data-testid="file-server-lately">
      <p className="min-w-0 flex-1 basis-60 text-pretty">{t(left.length > 0 ? 'matching.lately' : 'matching.latelyTaken', { count: some.length, formatted: count(some.length) })}</p>
      <Button
        type="button"
        variant={left.length > 0 ? 'secondary' : 'ghost'}
        size="sm"
        onClick={() => (left.length > 0 ? onChoose(left, projectFrom) : onChoose(taken, () => undefined))}
        data-attr="file-server-offer"
        data-testid="file-server-offer"
      >
        {t(left.length > 0 ? 'matching.latelyTake' : 'matching.latelyUndo')}
      </Button>
    </div>
  )
}
