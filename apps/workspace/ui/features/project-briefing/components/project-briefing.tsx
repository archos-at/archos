'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { TimeAgo } from '@/components/ui/time-ago'
import { useChatStore } from '@/features/chat/store'
import { useFolderRequest } from '@/features/file-server'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { FolderRequest } from '@/lib/file-server/wire'
import type { BriefedFile, BriefedPerson, BriefedServer, ProjectBriefing as Briefing } from '@/lib/projects/project-briefing-types'
import { cn } from '@/lib/utils'

const LINK = cn('rounded-inline underline-offset-2 hover:underline', FOCUS_RING)

const ANSWER_AND_STEP = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5'

/** Where a project stands and whom to ask, for a person who does not work in it every day. */
export function ProjectBriefing({ briefing, children }: { briefing: Briefing; children?: ReactNode }): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  const { projectId, projectName, phase, toAsk, areLeads, asksInChat, documents, decisions, folderToAskFor } = briefing
  const files = `/app/projects/${encodeURIComponent(projectId)}/files`
  return (
    <section aria-label={t('title')} className="bg-sheet rounded-surface mx-auto mt-1 w-full max-w-xl p-4 shadow-sm" data-testid="project-briefing">
      <h2 className="text-sm font-medium">{t('title')}</h2>
      <dl className="mt-3 flex flex-col gap-3 text-[13px]">
        <BriefingRow term={t('phase')}>{phase ?? <span className="text-muted-foreground">{t('noPhase')}</span>}</BriefingRow>
        {toAsk.length > 0 && (
          <BriefingRow term={t(areLeads ? 'leads' : 'onIt')}>
            <div className={ANSWER_AND_STEP}>
              <span><People people={toAsk} /></span>
              <AskThem people={areLeads ? toAsk : toAsk.slice(0, 1)} projectName={projectName} inChat={asksInChat} />
            </div>
          </BriefingRow>
        )}
        {documents && (
          <BriefingRow term={t('documents')}>
            {documents.length > 0 ? (
              <Files files={documents} attr="project-briefing-document" />
            ) : (
              <span className="text-muted-foreground">
                {t('noDocuments')} <WayToFiles href={files} label={t('openFiles')} />
              </span>
            )}
          </BriefingRow>
        )}
        {folderToAskFor && <MissingFolder projectId={projectId} initial={folderToAskFor} />}
        {children}
        {decisions.length > 0 && (
          <BriefingRow term={t('decisions')}>
            <Files files={decisions} attr="project-briefing-decision" />
          </BriefingRow>
        )}
      </dl>
    </section>
  )
}

function MissingFolder({ projectId, initial }: { projectId: string; initial: FolderRequest }): JSX.Element {
  const t = useTranslations(chatCopy, 'briefing')
  const { locale } = useLocale()
  const { asked, askedOf, asking, ask } = useFolderRequest(projectId, initial)
  const names = new Intl.ListFormat(locale, { type: 'conjunction' }).format(askedOf)
  const says = asked ? (names ? t('folderAskedOf', { names }) : t('folderAsked')) : names ? t('folderMissingNamed', { names }) : t('folderMissing')
  return (
    <BriefingRow term={t('server')}>
      <div className={ANSWER_AND_STEP}>
        <p role="status" className="text-muted-foreground min-w-0 flex-1">{says}</p>
        {!asked && (
          <Button type="button" variant="secondary" size="sm" loading={asking} onClick={() => void ask()} data-attr="project-briefing-folder" data-testid="project-briefing-folder">
            {t('askForFolder')}
          </Button>
        )}
      </div>
    </BriefingRow>
  )
}

/** The first question of a newcomer to the people who know: a message in the chat where the office writes to one another there, a mail otherwise. Sending it stays with the reader. */
function AskThem({ people, projectName, inChat }: { people: readonly BriefedPerson[]; projectName: string; inChat: boolean }): JSX.Element | null {
  const t = useTranslations(chatCopy, 'briefing')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  const label = people.length === 1 ? t('ask', { name: people[0].name }) : t('askLeads')
  const look = { variant: 'secondary', size: 'sm', 'data-attr': 'project-briefing-ask', 'data-testid': 'project-briefing-ask' } as const
  if (inChat) {
    const names = people.map(({ name }) => `@${name}`).join(' ')
    return (
      <Button type="button" {...look} onClick={() => setComposerPrefill(`${names} ${t('question')}`, people.map(({ userId, name }) => ({ targetId: userId, display: name })))}>
        {label}
      </Button>
    )
  }
  const addresses = people.flatMap(({ email }) => email ?? [])
  if (addresses.length === 0) return null
  return (
    <Button asChild {...look}>
      <a href={`mailto:${addresses.join(',')}?subject=${encodeURIComponent(projectName)}&body=${encodeURIComponent(t('mail', { project: projectName }))}`}>
        <Mail aria-hidden />
        {label}
      </a>
    </Button>
  )
}

function WayToFiles({ href, label }: { href: string; label: string }): JSX.Element {
  return (
    <Link href={href} className={cn('text-foreground rounded-inline underline underline-offset-2', FOCUS_RING)} data-attr="project-briefing-files">
      {label}
    </Link>
  )
}

export function BriefedServerRow({ server }: { server: BriefedServer }): JSX.Element | null {
  const t = useTranslations(chatCopy, 'briefing')
  if (!server) return null
  return (
    <BriefingRow term={t('serverNewest')}>
      <Files files={server.files} attr="project-briefing-server" />
    </BriefingRow>
  )
}

function BriefingRow({ term, children }: { term: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex gap-x-4 gap-y-0.5 max-sm:flex-col">
      <dt className="text-muted-foreground w-36 shrink-0">{term}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  )
}

function People({ people }: { people: readonly BriefedPerson[] }): JSX.Element {
  const { locale } = useLocale()
  const byName = new Map(people.map((person) => [person.name, person]))
  const parts = new Intl.ListFormat(locale, { type: 'conjunction' }).formatToParts([...byName.keys()])
  return (
    <>
      {parts.map(({ type, value }, at) => {
        const email = type === 'element' ? byName.get(value)?.email : null
        return email ? (
          <a key={at} href={`mailto:${email}`} title={email} className={LINK} data-attr="project-briefing-person">
            {value}
          </a>
        ) : (
          <span key={at}>{value}</span>
        )
      })}
    </>
  )
}

function Files({ files, attr }: { files: readonly BriefedFile[]; attr: string }): JSX.Element {
  const { locale } = useLocale()
  return (
    <ul className="flex flex-col gap-1">
      {files.map(({ name, href, at, begins }) => (
        <li key={href}>
          <div className="flex min-w-0 items-baseline gap-3">
            <Link href={href} title={name} className={cn(LINK, 'min-w-0 flex-1 truncate')} data-attr={attr}>
              {name}
            </Link>
            {at && <TimeAgo date={at} locale={locale} className="text-muted-foreground shrink-0 text-xs" />}
          </div>
          {begins && <p className="text-muted-foreground line-clamp-2 text-xs text-pretty">{begins}</p>}
        </li>
      ))}
    </ul>
  )
}
