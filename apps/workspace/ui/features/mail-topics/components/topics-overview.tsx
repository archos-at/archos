'use client'

import { useHeightGlide } from '@/components/motion/height-glide'
import { PresentRows } from '@/components/motion/presence-list'
import type { JSX, ReactNode, Ref } from 'react'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { WhileOpen } from '@/components/ui/while-open'
import {
  createProjectTopic,
  deleteProjectTopic,
  listProjectTopics,
  mergeProjectTopic,
  topicPageHref,
  updateProjectTopic,
} from '@/adapters/api/project-topics-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { useTranslations } from '@/i18n'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import type { ProjectTopicsView, ProjectTopicView } from '@/lib/project-topics/project-topics-wire'
import { TopicForm, type TopicFormValues } from './topic-form'

export interface TopicsOverviewClient {
  list(projectId: string): Promise<ProjectTopicsView>
  create(projectId: string, values: TopicFormValues): Promise<ProjectTopicView>
  update(projectId: string, topicId: string, values: TopicFormValues): Promise<ProjectTopicView>
  remove(projectId: string, topicId: string): Promise<void>
  merge(projectId: string, topicId: string, into: string): Promise<ProjectTopicView>
}

export const topicsOverviewClient: TopicsOverviewClient = {
  list: (projectId) => listProjectTopics(projectId),
  create: createProjectTopic,
  update: updateProjectTopic,
  remove: deleteProjectTopic,
  merge: mergeProjectTopic,
}

export interface TopicsOverviewProps {
  projectId: string
  initial: ProjectTopicsView
  client?: TopicsOverviewClient
}

export function TopicTags({ tags }: { tags: readonly string[] }): JSX.Element | null {
  if (tags.length === 0) return null
  return (
    <span className="flex flex-wrap gap-1" data-testid="topic-tags">
      {tags.map((tag) => (
        <Chip key={tag} variant="outline" size="sm">
          {tag}
        </Chip>
      ))}
    </span>
  )
}

/** A row whose words give way to the form that edits them, in a height that follows. */
function TopicRow({ ref, isEditing, children }: { ref?: Ref<HTMLLIElement>; isEditing: boolean; children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null)
  useHeightGlide(frame, isEditing)
  return (
    <li ref={ref} data-testid="topics-row">
      <div ref={frame}>
        <div key={String(isEditing)} className="arrives flex flex-col gap-1.5 py-3">
          {children}
        </div>
      </div>
    </li>
  )
}

export function TopicsOverview({ projectId, initial, client = topicsOverviewClient }: TopicsOverviewProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const [view, setView] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [merging, setMerging] = useState<ProjectTopicView | null>(null)
  const [mergeInto, setMergeInto] = useState('')
  const [deleting, setDeleting] = useState<ProjectTopicView | null>(null)
  const [formKey, setFormKey] = useState(0)

  const reload = async (): Promise<void> => {
    setView(await client.list(projectId))
  }

  const run = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    try {
      await work()
      await reload()
      return true
    } catch (error) {
      const reason = error instanceof ApiRequestError ? error.reason : null
      toast.error(reason === 'topic-name-taken' ? t('nameTaken') : reason === 'topic-has-agreed-state' ? t('agreements.hasAgreedState') : t('failed'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const othersThan = (topicId: string): ProjectTopicView[] => view.topics.filter((topic) => topic.id !== topicId)

  return (
    <div className="h-full overflow-y-auto">
      <div className="listing-container flex flex-col gap-6 px-4 pb-4 pt-2 md:gap-8 md:px-8" data-testid="topics-overview">
        <p className="text-muted-foreground max-w-3xl text-sm">{t('intro')}</p>
        {view.canEdit && (
          <section className="max-w-xl">
            <TopicForm
              key={formKey}
              testId="topic-create"
              submitLabel={t('create')}
              busy={busy}
              onSubmit={(values) =>
                void run(async () => {
                  await client.create(projectId, values)
                }).then((done) => done && setFormKey((key) => key + 1))
              }
            />
          </section>
        )}
        {view.topics.length === 0 ? (
          <p className="arrives text-muted-foreground text-sm" data-testid="topics-none">
            {t('none')}
          </p>
        ) : (
          <ul className="divide-border flex flex-col divide-y" data-testid="topics-list">
            <PresentRows>
              {view.topics.map((topic) => (
                <TopicRow key={topic.id} isEditing={editing === topic.id}>
                  {editing === topic.id ? (
                    <TopicForm
                      testId="topic-edit"
                      initial={topic}
                      submitLabel={t('save')}
                      busy={busy}
                      onCancel={() => setEditing(null)}
                      onSubmit={(values) =>
                        void run(async () => {
                          await client.update(projectId, topic.id, values)
                        }).then((done) => done && setEditing(null))
                      }
                    />
                  ) : (
                    <>
                      <Link href={topicPageHref(projectId, topic.id)} className="text-sm font-medium hover:underline [overflow-wrap:anywhere]" data-attr="topics-row-open">
                        {topic.name}
                      </Link>
                      {topic.definition && <p className="text-muted-foreground text-sm [overflow-wrap:anywhere]">{topic.definition}</p>}
                      <TopicTags tags={topic.tags} />
                      {view.canEdit && (
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(topic.id)} data-testid="topics-row-edit" data-attr="topics-row-edit">
                            {t('edit')}
                          </Button>
                          {view.topics.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setMergeInto('')
                                setMerging(topic)
                              }}
                              data-testid="topics-row-merge"
                              data-attr="topics-row-merge"
                            >
                              {t('merge')}
                            </Button>
                          )}
                          <Button type="button" size="sm" variant="secondary" onClick={() => setDeleting(topic)} data-testid="topics-row-delete" data-attr="topics-row-delete">
                            {t('delete')}
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </TopicRow>
              ))}
            </PresentRows>
          </ul>
        )}
      </div>
      <WhileOpen value={merging}>
        {(merging, open) => (
          <ConfirmDialog
            open={open}
            onOpenChange={(next) => !next && setMerging(null)}
            title={t('mergeInto', { name: merging.name })}
            confirmLabel={t('merge')}
            cancelLabel={t('cancel')}
            confirmDisabled={mergeInto === ''}
            pending={busy}
            confirmTestId="topics-merge-confirm"
            onConfirm={async () => {
              const target = othersThan(merging.id).find((topic) => topic.id === mergeInto)
              if (!target) return
              const done = await run(async () => {
                await client.merge(projectId, merging.id, target.id)
              })
              if (done) {
                toast.success(t('merged', { name: target.name }))
                setMerging(null)
              }
            }}
          >
            <Select value={mergeInto} onValueChange={setMergeInto}>
              <SelectTrigger aria-label={t('mergeInto', { name: merging.name })} data-testid="topics-merge-into">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {othersThan(merging.id).map((topic) => (
                  <SelectItem key={topic.id} value={topic.id}>
                    {topic.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConfirmDialog>
        )}
      </WhileOpen>
      <WhileOpen value={deleting}>
        {(deleting, open) => (
          <ConfirmDialog
            open={open}
            onOpenChange={(next) => !next && setDeleting(null)}
            title={t('deleteConfirm', { name: deleting.name })}
            confirmLabel={t('delete')}
            cancelLabel={t('cancel')}
            tone="destructive"
            pending={busy}
            confirmTestId="topics-delete-confirm"
            onConfirm={async () => {
              const done = await run(async () => {
                await client.remove(projectId, deleting.id)
              })
              if (done) {
                toast.success(t('deleted'))
                setDeleting(null)
              }
            }}
          />
        )}
      </WhileOpen>
    </div>
  )
}
