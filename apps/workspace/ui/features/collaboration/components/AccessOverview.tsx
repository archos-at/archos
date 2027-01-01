'use client'

import type { JSX } from 'react'
import { useId } from 'react'
import type { ReactNode } from 'react'
import { Users } from 'lucide-react'

import { motion, springSnap } from '@/components/motion'

import { PersonAvatar } from '@/components/ui/avatar-stack'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type {
  ResourceAccessEntry,
  ResourceRole,
  ResourceSharingState,
} from '@/lib/sharing/types'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'
import { AccessChip, namedAudienceCount } from './AccessChip'
import { sortByRoleThenName } from './ParticipantStrip'

const GROUPS: ReadonlyArray<{ role: ResourceRole; headingKey: string }> = [
  { role: 'owner', headingKey: 'sharing.overview.ownersHeading' },
  { role: 'collaborator', headingKey: 'sharing.overview.collaboratorsHeading' },
  { role: 'viewer', headingKey: 'sharing.overview.viewersHeading' },
]

const CONSEQUENCE: Record<string, string> = {
  private: 'sharing.overview.viaVisibilityPrivate',
  project: 'sharing.overview.viaVisibilityProject',
  organization: 'sharing.overview.viaVisibilityOrganization',
}

export interface AccessOverviewProps {
  state: ResourceSharingState
  currentUserId?: string | null
  renderActions?: (entry: ResourceAccessEntry) => ReactNode
  showVisibility?: boolean
  className?: string
}

export function AccessOverview({
  state,
  currentUserId = null,
  renderActions,
  showVisibility = true,
  className,
}: AccessOverviewProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const instanceId = useId()

  const ordered = sortByRoleThenName(state.entries)
  const count = ordered.length
  const countLabel = count === 1 ? t('sharing.overview.countOne') : t('sharing.overview.countMany', { count })
  const namedOthers = namedAudienceCount(ordered, currentUserId)

  const nameById = new Map(ordered.map((entry) => [entry.person.userId, entry.person.name]))

  const reasonFor = (entry: ResourceAccessEntry): string => {
    if (entry.reason !== 'grant') return t(`sharing.reasons.${entry.reason}`)
    const granter = entry.grantedBy ? nameById.get(entry.grantedBy) : null
    return granter ? t('sharing.reasons.grant', { name: granter }) : t('sharing.reasons.grantUnknown')
  }

  return (
    <section className={cn('space-y-6', className)} data-testid="access-overview">
      {showVisibility && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <AccessChip visibility={state.visibility} sharedWith={namedOthers} size="md" />
            {/* Under a wider visibility more people read along than are listed, so no number stands beside the rule. */}
            {state.visibility === 'private' && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {countLabel}
              </span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t(CONSEQUENCE[state.visibility] ?? CONSEQUENCE.private)}
          </p>
        </div>
      )}

      <div className="space-y-4">
        {count > 0 && !showVisibility && (
          <div className="flex items-baseline justify-between gap-3">
            <SectionLabel as="h3">{t('sharing.overview.namedHeading')}</SectionLabel>
            <span className="text-xs tabular-nums text-muted-foreground">
              {countLabel}
            </span>
          </div>
        )}

        {count === 0 ? (
          <EmptyState
            variant="bare"
            icon={Users}
            title={t('sharing.overview.title')}
            description={t(CONSEQUENCE[state.visibility] ?? CONSEQUENCE.private)}
          />
        ) : (
          GROUPS.map(({ role, headingKey }) => {
            const group = ordered.filter((entry) => entry.role === role)
            if (group.length === 0) return null
            return (
              <motion.div
                key={role}
                layout
                transition={springSnap}
                className="space-y-1"
                data-testid={`access-group-${role}`}
              >
                <SectionLabel as="h3">{t(headingKey)}</SectionLabel>
                <ul className="-mx-2">
                  {group.map((entry) => (
                    <motion.li
                      key={entry.person.userId}
                      layout
                      layoutId={`${instanceId}-${entry.person.userId}`}
                      transition={springSnap}
                      data-testid="access-row"
                      data-role={entry.role}
                      data-reason={entry.reason}
                      className="arrives flex items-center gap-3 rounded-lg px-2 py-2 transition-colors duration-quick ease-out hover:bg-hover motion-reduce:transition-none"
                    >
                      <PersonAvatar person={entry.person} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {entry.person.name}
                          {entry.person.userId === currentUserId && (
                            <span className="font-normal text-muted-foreground">
                              {' '}
                              ({t('sharing.overview.you')})
                            </span>
                          )}
                        </p>
                        {/* Why they are here — quiet, but never absent. */}
                        <p className="truncate text-xs text-muted-foreground">{reasonFor(entry)}</p>
                        {/* Still shared with, no longer able to read what the chat
                            drew on (ADR-0088). Said plainly, never with the folder. */}
                        {entry.lostAccess && (
                          <p data-testid="access-lost" className="text-xs font-medium text-warning">
                            {t('sharing.lostAccess')}
                          </p>
                        )}
                      </div>
                      {/* No role label on the read-only overview: the group
                          heading above already says it, and repeating it per row
                          is noise in a panel meant to be scanned. */}
                      {renderActions && (
                        <div className="flex shrink-0 items-center gap-1.5">{renderActions(entry)}</div>
                      )}
                    </motion.li>
                  ))}
                </ul>
              </motion.div>
            )
          })
        )}
      </div>
    </section>
  )
}
