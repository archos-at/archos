'use client'

import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { SECTION_CONTENT_WIDTH, SECTION_HEADER_CLASS } from '@/components/shell/section-layout'
import { WhileOpen } from '@/components/ui/while-open'
import type { JSX } from 'react'
import { useCallback, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Chip } from '@/components/ui/chip'
import { PageHeader } from '@/components/ui/page-header'
import { getProjectTopic, splitProjectTopic, topicPageHref, topicsHref } from '@/adapters/api/project-topics-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { documentFilesHref } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import { partyLabel } from '@/lib/project-parties/party-vocabulary'
import type { ProjectTopicPageView, ProjectTopicSplitInput, ProjectTopicView, TopicMailView } from '@/lib/project-topics/project-topics-wire'
import { cn } from '@/lib/utils'
import { agreementClient, QuoteDialog, TopicAgreements, type AgreementClient } from './topic-agreements'
import { TopicForm } from './topic-form'
import { TopicTags } from './topics-overview'

export interface TopicPageClient {
  get(projectId: string, topicId: string): Promise<ProjectTopicPageView>
  split(projectId: string, topicId: string, body: ProjectTopicSplitInput): Promise<ProjectTopicView>
}

export const topicPageClient: TopicPageClient = {
  get: (projectId, topicId) => getProjectTopic(projectId, topicId),
  split: splitProjectTopic,
}

export interface TopicPageProps {
  projectId: string
  initial: ProjectTopicPageView
  client?: TopicPageClient
  agreements?: AgreementClient
}

/** What a chosen mail moves when the topic is split: its whole thread when the thread is under the topic, else the mail. */
export function splitLinksOf(mails: readonly TopicMailView[], chosen: ReadonlySet<string>): Pick<ProjectTopicSplitInput, 'threadIds' | 'entryIds'> {
  const threadIds = new Set<string>()
  const entryIds = new Set<string>()
  for (const mail of mails) {
    if (!chosen.has(mail.entryId)) continue
    if (mail.via === 'thread') threadIds.add(mail.threadId)
    else entryIds.add(mail.entryId)
  }
  return { threadIds: [...threadIds], entryIds: [...entryIds] }
}

/** Choosing a mail its thread carries chooses every mail of that thread: they move together. */
export function toggledChoice(mails: readonly TopicMailView[], chosen: ReadonlySet<string>, mail: TopicMailView): Set<string> {
  const next = new Set(chosen)
  const together = mail.via === 'thread' ? mails.filter((other) => other.via === 'thread' && other.threadId === mail.threadId) : [mail]
  const on = !chosen.has(mail.entryId)
  for (const member of together) {
    if (on) next.add(member.entryId)
    else next.delete(member.entryId)
  }
  return next
}

export function TopicPage({ projectId, initial, client = topicPageClient, agreements = agreementClient }: TopicPageProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const { locale } = useLocale()
  const router = useRouter()
  const [view, setView] = useState(initial)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [quoting, setQuoting] = useState<TopicMailView | null>(null)
  const { topic, mails } = view
  const reload = useCallback(async (): Promise<void> => {
    setView(await client.get(projectId, topic.id))
  }, [client, projectId, topic.id])
  const stopQuoting = useCallback(() => setQuoting(null), [])
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

  const split = async (values: { name: string; definition: string | null; tags: string[] }): Promise<void> => {
    setBusy(true)
    try {
      const created = await client.split(projectId, topic.id, { ...values, ...splitLinksOf(mails, chosen) })
      toast.success(t('splitDone', { name: created.name }))
      setChosen(new Set())
      await reload()
      router.push(topicPageHref(projectId, created.id))
    } catch (error) {
      toast.error(error instanceof ApiRequestError && error.reason === 'topic-name-taken' ? t('nameTaken') : t('failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="@container/section flex h-full min-h-0 flex-col">
      <div data-titled-above="" className={cn(SECTION_HEADER_CLASS, SECTION_CONTENT_WIDTH)}>
        <PageHeader
          crumb={
            <Link href={topicsHref(projectId)} className="hover:underline" data-attr="topic-page-all">
              {t('all')}
            </Link>
          }
          title={topic.name}
          subtitle={topic.definition ?? undefined}
          subtitleOnPhone
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="listing-container flex flex-col gap-6 px-4 pb-4 pt-2 md:gap-8 md:px-8" data-testid="topic-page">
          <TopicTags tags={topic.tags} />
          <TopicAgreements projectId={projectId} topicId={topic.id} agreements={view.agreements} canEdit={view.canEdit} client={agreements} onChanged={reload} />
          <section className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs tabular-nums" data-testid="topic-page-count">
              {t('mails', { count: mails.length })}
            </p>
            {view.truncated && <p className="text-muted-foreground text-xs">{t('truncated', { count: mails.length })}</p>}
            {mails.length === 0 ? (
              <p className="text-muted-foreground text-sm" data-testid="topic-page-empty">
                {t('noMails')}
              </p>
            ) : (
              <ol className="divide-border flex flex-col divide-y" data-testid="topic-page-mails">
                <PresentRows>
                  {mails.map((mail) => (
                    <li key={mail.entryId} className="flex items-start gap-3 py-2.5" data-testid="topic-page-mail">
                      {view.canEdit && (
                        <Checkbox
                          className="mt-1"
                          checked={chosen.has(mail.entryId)}
                          onCheckedChange={() => setChosen((current) => toggledChoice(mails, current, mail))}
                          aria-label={mail.heading}
                          data-testid="topic-page-choose"
                        />
                      )}
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <p className="text-sm [overflow-wrap:anywhere]">
                          <span className="tabular-nums">{dateTime.format(new Date(mail.sentAt))}</span>
                          {' · '}
                          <span className="font-medium">{mail.party ? partyLabel(mail.party, locale) : mail.sender}</span>
                        </p>
                        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <Link href={documentFilesHref(projectId, mail.documentId)} className="hover:underline [overflow-wrap:anywhere]" data-attr="topic-page-open-thread">
                            {mail.threadName}
                          </Link>
                          <Chip variant="muted" size="sm">
                            {mail.via === 'thread' ? t('viaThread') : t('viaMail')}
                          </Chip>
                        </p>
                      </div>
                      {view.canEdit && (
                        <Button size="sm" variant="ghost" onClick={() => setQuoting(mail)} data-testid="topic-page-quote">
                          {t('agreements.quoteMail')}
                        </Button>
                      )}
                    </li>
                  ))}
                </PresentRows>
              </ol>
            )}
          </section>
          <Arrival>
            {view.canEdit && chosen.size > 0 && (
              <section className="flex max-w-xl flex-col gap-2" data-testid="topic-page-split">
                <p className="text-sm font-medium">{t('split')}</p>
                <p className="text-muted-foreground text-xs">{t('splitHint')}</p>
                <TopicForm testId="topic-split" submitLabel={t('split')} busy={busy} onSubmit={(values) => void split(values)} />
              </section>
            )}
          </Arrival>
          <WhileOpen value={quoting}>
            {(mail, open) => <QuoteDialog open={open} projectId={projectId} topicId={topic.id} mail={mail} client={agreements} onClose={stopQuoting} onDone={reload} />}
          </WhileOpen>
        </div>
      </div>
    </div>
  )
}
