'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { Brain, Pin, Users } from 'lucide-react'
import { listProjectMembers, type ProjectMember } from '@/adapters/api/project-members-client'
import { AvatarStack } from '@/components/ui/avatar-stack'
import { BentoFigure, BentoTile, type BentoSpan } from '@/components/ui/bento'
import { Chip } from '@/components/ui/chip'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { settingsCopy } from '@/i18n/namespaces/settings'
import type { MemoryGlance } from '../../lib/memory-glance'

type Roster = { state: 'loading' } | { state: 'error' } | { state: 'ready'; members: ProjectMember[] }

/** Null where the notes could not be read. */
export function MemoryTile({
  memory,
  href,
  span = 'small',
}: {
  memory: MemoryGlance | null
  href: string
  span?: BentoSpan
}): JSX.Element {
  const t = useTranslations(settingsCopy)

  return (
    <BentoTile
      label={t('project.overview.memory.label')}
      icon={Brain}
      span={span}
      href={href}
      linkLabel={t('project.overview.memory.open')}
      data-testid="overview-memory"
    >
      {memory ? <MemoryBody memory={memory} /> : <p className="text-muted-foreground text-sm">{t('project.overview.memory.error')}</p>}
    </BentoTile>
  )
}

function MemoryBody({ memory: { count, toReview, shown } }: { memory: MemoryGlance }): JSX.Element {
  const t = useTranslations(settingsCopy)
  if (count === 0) {
    return <p className="text-muted-foreground text-sm">{t('project.overview.memory.empty')}</p>
  }
  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <BentoFigure
          value={count}
          caption={t('project.overview.memory.notes', { count })}
        />
        <Chip variant={toReview > 0 ? 'warning' : 'success'} size="sm">
          {toReview > 0
            ? t('project.overview.memory.toReview', { count: toReview })
            : t('project.overview.memory.allReviewed')}
        </Chip>
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {shown.map((note) => (
          <li key={note.id} className="flex items-start gap-1.5">
            {note.pinned && (
              <Pin className="text-muted-foreground mt-1 size-3 shrink-0" aria-hidden />
            )}
            <span className="line-clamp-2 min-w-0">{note.content}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

function useRoster(projectId: string): Roster {
  const [roster, setRoster] = useState<Roster>({ state: 'loading' })
  useEffect(() => {
    let live = true
    listProjectMembers(projectId)
      .then((members) => {
        if (live) setRoster({ state: 'ready', members: members.filter((member) => member.role) })
      })
      .catch(() => {
        if (live) setRoster({ state: 'error' })
      })
    return () => {
      live = false
    }
  }, [projectId])
  return roster
}

export function MembersTile({
  projectId,
  href,
  span = 'small',
}: {
  projectId: string
  href: string
  span?: BentoSpan
}): JSX.Element {
  const t = useTranslations(settingsCopy)
  const roster = useRoster(projectId)

  return (
    <BentoTile
      label={t('project.overview.members.label')}
      icon={Users}
      span={span}
      href={href}
      linkLabel={t('project.overview.members.open')}
      data-testid="overview-members"
    >
      <div className="flex min-h-26 flex-col gap-3" data-testid="overview-members-body">
        <MembersBody roster={roster} />
      </div>
    </BentoTile>
  )
}

function MembersBody({ roster }: { roster: Roster }): JSX.Element {
  const t = useTranslations(settingsCopy)
  if (roster.state === 'loading') {
    return (
      <>
        <div aria-hidden>
          <Skeleton className="h-9 w-16" />
          <Skeleton className="mt-1 h-5 w-32" />
        </div>
        <Skeleton className="h-8 w-28 rounded-full" aria-hidden />
      </>
    )
  }
  if (roster.state === 'error') return <p className="text-muted-foreground text-sm">{t('project.overview.members.error')}</p>
  if (roster.members.length === 0) return <p className="text-muted-foreground text-sm">{t('project.overview.members.empty')}</p>
  return (
    <>
      <BentoFigure value={roster.members.length} caption={t('project.overview.members.count', { count: roster.members.length })} />
      <AvatarStack
        people={roster.members.map((member) => ({
          userId: member.userId,
          name: member.name,
          profilePictureUrl: member.profilePictureUrl,
        }))}
        max={6}
      />
    </>
  )
}
