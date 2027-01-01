'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import Link from 'next/link'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { PresentChips } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  createProjectTopic,
  linkTopic,
  listProjectTopics,
  topicPageHref,
  unlinkTopic,
  type TopicLinkTarget,
} from '@/adapters/api/project-topics-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { useTranslations } from '@/i18n'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import type { ProjectTopicCreateInput, ProjectTopicsView, ProjectTopicView, TopicLabelView } from '@/lib/project-topics/project-topics-wire'
import { matchesEveryWord } from '@/shared/utils/every-word'

export interface TopicChipsClient {
  list(projectId: string): Promise<ProjectTopicsView>
  create(projectId: string, body: ProjectTopicCreateInput): Promise<ProjectTopicView>
  link(projectId: string, topicId: string, target: TopicLinkTarget): Promise<void>
  unlink(projectId: string, topicId: string, target: TopicLinkTarget): Promise<void>
}

export const topicChipsClient: TopicChipsClient = {
  list: (projectId) => listProjectTopics(projectId),
  create: createProjectTopic,
  link: linkTopic,
  unlink: unlinkTopic,
}

export interface TopicChipsProps {
  projectId: string
  topics: readonly TopicLabelView[]
  target: TopicLinkTarget
  canEdit: boolean
  onChanged: () => void
  client?: TopicChipsClient
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function TopicChips({ projectId, topics, target, canEdit, onChanged, client = topicChipsClient }: TopicChipsProps): JSX.Element | null {
  const t = useTranslations(mailTopicsCopy)
  const [open, setOpen] = useState(false)
  const [book, setBook] = useState<ProjectTopicsView | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const scope = target.kind === 'thread' ? 'thread' : 'mail'

  if (topics.length === 0 && !canEdit) return null

  const opened = (next: boolean): void => {
    setOpen(next)
    if (next) {
      setQuery('')
      client.list(projectId).then(setBook, () => toast.error(t('loadFailed')))
    }
  }

  const failed = (error: unknown): void => {
    toast.error(error instanceof ApiRequestError && error.reason === 'topic-name-taken' ? t('nameTaken') : t('failed'))
  }

  const put = async (topic: TopicLabelView): Promise<void> => {
    setBusy(true)
    try {
      await client.link(projectId, topic.id, target)
      toast.success(t('chips.added', { name: topic.name }))
      setOpen(false)
      onChanged()
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }

  const createAndPut = async (name: string): Promise<void> => {
    setBusy(true)
    try {
      const created = await client.create(projectId, { name })
      await client.link(projectId, created.id, target)
      toast.success(t('chips.added', { name: created.name }))
      setOpen(false)
      onChanged()
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (topic: TopicLabelView): Promise<void> => {
    try {
      await client.unlink(projectId, topic.id, target)
      toast.success(t('chips.removed', { name: topic.name }))
      onChanged()
    } catch (error) {
      failed(error)
    }
  }

  const taken = new Set(topics.map((topic) => topic.id))
  const wanted = query.trim()
  const choices = (book?.topics ?? []).filter(
    (topic) => !taken.has(topic.id) && (matchesEveryWord([topic.name], wanted) || topic.tags.some((tag) => sameName(tag, wanted))),
  )
  const mayCreate = wanted !== '' && !(book?.topics ?? []).some((topic) => sameName(topic.name, wanted))

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid={`topic-chips-${scope}`}>
      <PresentChips>
        {topics.map((topic) => (
          <Chip key={topic.id} variant="secondary" size="sm" className="max-w-[16rem]" data-testid="topic-chip">
            <Link href={topicPageHref(projectId, topic.id)} className="truncate hover:underline" data-attr="topic-chip-open">
              {topic.name}
            </Link>
            {canEdit && (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground touch-target -mr-1 rounded-full"
                aria-label={t('chips.remove', { name: topic.name })}
                onClick={() => void remove(topic)}
                data-testid="topic-chip-remove"
                data-attr="topic-chip-remove"
              >
                <X className="size-3" aria-hidden />
              </button>
            )}
          </Chip>
        ))}
      </PresentChips>
      {canEdit && (
        <Popover open={open} onOpenChange={opened}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="touch-target h-5 gap-0.5 rounded-full px-2 text-[11px]"
              aria-label={target.kind === 'thread' ? t('chips.addThread') : t('chips.addFor')}
              data-testid="topic-chips-add"
              data-attr="topic-chips-add"
            >
              <Plus className="size-3" aria-hidden />
              {t('chips.add')}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-72 flex-col gap-2 text-sm" data-testid="topic-chips-picker">
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const exact = (book?.topics ?? []).find((topic) => sameName(topic.name, wanted) && !taken.has(topic.id))
                if (exact) void put(exact)
                else if (mayCreate) void createAndPut(wanted)
              }}
            >
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('chips.search')}
                aria-label={t('chips.search')}
                autoFocus
                data-testid="topic-chips-query"
              />
            </form>
            {book === null ? (
              <p className="text-muted-foreground text-xs">{t('chips.loading')}</p>
            ) : (
              <ul className="animate-arrive flex max-h-60 flex-col gap-1 overflow-y-auto" data-testid="topic-chips-choices">
                {choices.map((topic) => (
                  <li key={topic.id}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-auto w-full flex-col items-start gap-0 py-1.5 text-left"
                      disabled={busy}
                      onClick={() => void put(topic)}
                      data-testid="topic-chips-pick"
                      data-attr="topic-chips-pick"
                    >
                      <span className="[overflow-wrap:anywhere]">{topic.name}</span>
                      {topic.definition && <span className="text-muted-foreground text-xs font-normal [overflow-wrap:anywhere]">{topic.definition}</span>}
                    </Button>
                  </li>
                ))}
                {mayCreate && (
                  <li>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-auto w-full justify-start py-1.5 text-left"
                      disabled={busy}
                      onClick={() => void createAndPut(wanted)}
                      data-testid="topic-chips-create"
                      data-attr="topic-chips-create"
                    >
                      {t('chips.createNamed', { name: wanted })}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
