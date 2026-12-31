'use client'

import { useEffect, useState, type JSX } from 'react'
import { listPeopleWithAccess, type ProjectMember } from '@/adapters/api/project-members-client'
import { SettingsRow } from '@/components/settings/settings-rows'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { settingsCopy } from '@/i18n/namespaces/settings'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import { formatCredits, formatTokens } from '@/lib/format'
import type { SimilarProjectsPage } from '@/lib/references/types'
import type { MemoryGlance } from '../../lib/memory-glance'
import { effectiveLimit } from '../settings/usage-settings'
import { NameGlance } from './name-glance'

type Roster = { state: 'loading' } | { state: 'error' } | { state: 'ready'; members: ProjectMember[] }

const ValueSkeleton = (): JSX.Element => <Skeleton className="inline-block h-4 w-24 align-middle" aria-hidden />

function useRoster(projectId: string): Roster {
  const [roster, setRoster] = useState<Roster>({ state: 'loading' })
  useEffect(() => {
    let live = true
    listPeopleWithAccess(projectId)
      .then((members) => {
        if (live) setRoster({ state: 'ready', members })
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

export function MembersRow({ projectId, href }: { projectId: string; href: string }): JSX.Element {
  const t = useTranslations(settingsCopy)
  const roster = useRoster(projectId)
  const value =
    roster.state === 'loading' ? (
      <ValueSkeleton />
    ) : roster.state === 'error' ? (
      t('project.overview.unreadable')
    ) : roster.members.length === 0 ? (
      t('project.overview.members.empty')
    ) : (
      <NameGlance names={roster.members.map((member) => member.name)} />
    )
  return (
    <SettingsRow
      label={t('project.nav.members')}
      value={roster.state === 'loading' ? value : <span className="arrives block min-w-0 truncate">{value}</span>}
      href={href}
      data-testid="overview-members"
    />
  )
}

/** `memory` is null where the notes could not be read. */
export function MemoryRow({ memory, href }: { memory: MemoryGlance | null; href: string }): JSX.Element {
  const t = useTranslations(settingsCopy)
  const value = !memory
    ? t('project.overview.unreadable')
    : memory.count === 0
      ? t('project.overview.memory.empty')
      : [
          t('project.overview.memory.notes', { count: memory.count }),
          memory.toReview > 0 ? t('project.overview.memory.toReview', { count: memory.toReview }) : null,
        ]
          .filter(Boolean)
          .join(' · ')
  return <SettingsRow label={t('project.nav.memory')} value={value} href={href} data-testid="overview-memory" />
}

export function UsageRow({ usage, href }: { usage: ProjectUsage; href: string }): JSX.Element {
  const t = useTranslations(settingsCopy)
  const tOrg = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const onOwnKey = usage.unit === 'token'
  const bare = (value: number): string => (onOwnKey ? formatTokens(value, locale) : formatCredits(value, locale))
  const withUnit = (value: string): string => tOrg(onOwnKey ? 'budgets.tokensValue' : 'budgets.creditsValue', { value })
  const ceiling = effectiveLimit(usage.projectLimit?.monthlyLimit ?? null, usage.orgLimit.monthlyLimit)
  const spent = bare(usage.month.amount)

  return (
    <SettingsRow
      label={t('project.nav.usage')}
      value={
        usage.blockedScope ? (
          <span className="text-destructive">{t('project.overview.usage.blocked')}</span>
        ) : (
          withUnit(ceiling === null ? spent : t('project.overview.usage.ofLimit', { spent, limit: bare(ceiling) }))
        )
      }
      href={href}
      data-testid="overview-usage"
    />
  )
}

/** `page` is null while the comparison is still running. */
export function SimilarProjectsRow({ page, href }: { page: SimilarProjectsPage | null; href: string }): JSX.Element {
  const t = useTranslations(settingsCopy)
  const alike = page?.projects.filter((project) => project.alike) ?? []
  const cut = page !== null && page.more > 0 && alike.length === page.projects.length
  return (
    <SettingsRow
      label={t('project.nav.references')}
      value={
        page === null ? (
          <ValueSkeleton />
        ) : (
          <span className="arrives block truncate">{alike.length === 0 ? t('project.overview.similar.none') : `${alike.length}${cut ? '+' : ''}`}</span>
        )
      }
      href={href}
      data-testid="overview-similar"
    />
  )
}
