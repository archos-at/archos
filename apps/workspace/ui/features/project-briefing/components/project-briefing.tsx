'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { TimeAgo } from '@/components/ui/time-ago'
import { useChatStore } from '@/features/chat/store'
import { useFolderRequest } from '@/features/file-server'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { FolderRequest } from '@/lib/file-server/wire'
import type { BriefedFile, ProjectBriefing as Briefing } from '@/lib/projects/project-briefing-types'
import { cn } from '@/lib/utils'

/** Where a person who does not work in the project every day begins: its newest files, or the one step that is missing. */
export function ProjectBriefing({ briefing }: { briefing: Briefing }): JSX.Element {
  if (briefing.kind === 'files') return <NewestFiles files={briefing.files} />
  if (briefing.kind === 'folder') return <MissingFolder projectId={briefing.projectId} initial={briefing.folder} />
  if (briefing.kind === 'documents') return <MissingDocuments projectId={briefing.projectId} />
  return <AskThem {...briefing} />
}

function NewestFiles({ files }: { files: readonly BriefedFile[] }): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  const { locale } = useLocale()
  return (
    <section aria-labelledby="project-briefing" className="mx-auto w-full max-w-md" data-testid="project-briefing">
      <h2 id="project-briefing" className="text-muted-foreground px-2 text-xs">
        {t('files')}
      </h2>
      <ul className="mt-1">
        {files.map(({ name, href, at }) => (
          <li key={href}>
            <Link href={href} title={name} className={cn('hover:bg-hover rounded-control duration-snap flex min-h-9 items-center gap-4 px-2 text-sm transition-colors ease-out motion-reduce:transition-none pointer-coarse:min-h-11', FOCUS_RING)} data-attr="project-briefing-file">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {at && <TimeAgo date={at} locale={locale} className="text-muted-foreground shrink-0 text-xs" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function OneStep({ says, children }: { says: string; children?: ReactNode }): JSX.Element {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center" data-testid="project-briefing">
      <p role="status" className="text-muted-foreground text-sm text-balance">{says}</p>
      {children}
    </div>
  )
}

function MissingFolder({ projectId, initial }: { projectId: string; initial: FolderRequest }): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  const { locale } = useLocale()
  const { asked, askedOf, asking, ask } = useFolderRequest(projectId, initial)
  if (asked) return <OneStep says={askedOf.length > 0 ? t('folderAskedOf', { names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(askedOf) }) : t('folderAsked')} />
  return (
    <OneStep says={t('folderMissing')}>
      <Button type="button" variant="secondary" size="sm" loading={asking} onClick={() => void ask()} data-attr="project-briefing-folder" data-testid="project-briefing-folder">
        {t('askForFolder')}
      </Button>
    </OneStep>
  )
}

function MissingDocuments({ projectId }: { projectId: string }): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  return (
    <OneStep says={t('noDocuments')}>
      <Button asChild variant="secondary" size="sm" data-attr="project-briefing-documents">
        <Link href={`/app/projects/${encodeURIComponent(projectId)}/files`}>{t('addDocuments')}</Link>
      </Button>
    </OneStep>
  )
}

/** The first question of a newcomer to the people who know: a message in the chat where the office writes to one another there, a mail otherwise. Sending it stays with the reader. */
function AskThem({ toAsk, areLeads, projectName, asksInChat }: Extract<Briefing, { kind: 'ask' }>): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  const people = areLeads ? toAsk : toAsk.slice(0, 1)
  const label = people.length === 1 ? t('ask', { name: people[0].name }) : t('askLeads')
  const look = { variant: 'secondary', size: 'sm', 'data-attr': 'project-briefing-ask', 'data-testid': 'project-briefing-ask' } as const
  const addresses = people.flatMap(({ email }) => email ?? [])
  const write = (): void => setComposerPrefill(`${people.map(({ name }) => `@${name}`).join(' ')} ${t('question')}`, people.map(({ userId, name }) => ({ targetId: userId, display: name })))
  return (
    <OneStep says={t('noDocuments')}>
      {asksInChat ? (
        <Button type="button" {...look} onClick={write}>
          {label}
        </Button>
      ) : (
        addresses.length > 0 && (
          <Button asChild {...look}>
            <a href={`mailto:${addresses.join(',')}?subject=${encodeURIComponent(projectName)}&body=${encodeURIComponent(t('mail', { project: projectName }))}`}>{label}</a>
          </Button>
        )
      )}
    </OneStep>
  )
}
