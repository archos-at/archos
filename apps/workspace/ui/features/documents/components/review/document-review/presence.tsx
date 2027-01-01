'use client'

import type { JSX } from 'react'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { identityInk } from '@/components/ui/avatar-identity'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { presenceCopy } from '@/i18n/namespaces/presence'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'
import type { DocumentReview as ReviewState } from '../../../hooks/use-document-review'
import { useRoomCompany } from '../../../hooks/use-room-company'

export function Presence({
  review,
  following = null,
  onFollow,
  compact = false,
}: {
  review: ReviewState
  following?: string | null
  onFollow?: (peerId: string | null) => void
  compact?: boolean
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const tPresence = useTranslations(presenceCopy)
  const { people: others, piloti: agent } = useRoomCompany(review.room)
  const forName = agent?.forName
  const onBehalf = forName ? tPresence('piloti.onBehalfOf', { name: forName }) : null
  if (others.length === 0 && !agent) return null
  if (!onFollow) {
    const folded = compact ? others.length + (agent ? 1 : 0) - 1 : 0
    return (
      <span aria-hidden className="relative flex items-center -space-x-1" data-testid="review-presence">
        {agent && (
          <span className="ring-background rounded-full ring-2">
            <AgentGlyph size="md" working={agent.working} label={onBehalf ?? PRODUCT_NAME} />
          </span>
        )}
        {others.map((person, index) => (
          <PersonAvatar
            key={person.userId}
            size="sm"
            className={cn('ring-background size-7 text-[10px] ring-2', folded > 0 && (agent || index > 0) && '@max-sm:hidden')}
            person={{ userId: person.userId, name: person.name, profilePictureUrl: null }}
          />
        ))}
        {folded > 0 && (
          <span
            data-testid="review-presence-more"
            className="bg-foreground text-background ring-background absolute -right-1 -bottom-1 hidden h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] leading-none font-medium ring-2 @max-sm:flex"
          >
            +{folded}
          </span>
        )}
      </span>
    )
  }
  return (
    <div className="flex items-center -space-x-1" data-testid="review-presence">
      {agent && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span data-testid="review-presence-agent" className="arrives ring-background rounded-full ring-2">
              <AgentGlyph size="md" working={agent.working} label={onBehalf ?? PRODUCT_NAME} />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {onBehalf ? (
              <>
                <span className="block">{onBehalf}</span>
                {agent.label && <span className="block">{agent.label}</span>}
              </>
            ) : (
              agent.label || t('review.agentWorking')
            )}
          </TooltipContent>
        </Tooltip>
      )}
      {others.map((person) => {
        const on = following === person.peerId
        return (
          <Tooltip key={person.userId}>
            <TooltipTrigger asChild>
              <button data-attr="review-peer"
                type="button"
                data-testid="review-peer"
                aria-pressed={on}
                aria-label={on ? t('review.unfollow', { name: person.name }) : t('review.follow', { name: person.name })}
                onClick={() => onFollow(on ? null : person.peerId)}
                className="arrives relative rounded-full focus-visible:ring-2"
              >
                <PersonAvatar
                  size="sm"
                  className="ring-background size-7 text-[10px] ring-2"
                  person={{ userId: person.userId, name: person.name, profilePictureUrl: null }}
                />
                <span
                  aria-hidden
                  className={cn('absolute -inset-[3px] rounded-full border-2', on ? 'opacity-100' : 'opacity-0')}
                  style={{ borderColor: identityInk(person.userId) }}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <span className="block">
                {on ? t('review.unfollow', { name: person.name }) : t('review.follow', { name: person.name })}
              </span>
              {person.page && <span className="block">{t('review.onPage', { name: person.name, page: person.page })}</span>}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
