'use client'

import type { FC } from 'react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { WorkingDots } from '@/components/ui/working-dots'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { cn } from '@/lib/utils'
import type { Typist } from '../lib/shared-thread-types'

export interface TypingPresenceProps {
  typists: Typist[]
  className?: string
}

const MAX_NAMED = 2

export const TypingPresence: FC<TypingPresenceProps> = ({ typists, className }) => {
  const t = useTranslations(collaborationCopy)
  if (typists.length === 0) return null

  const known = typists.flatMap((person) => (person.name === null ? [] : [{ ...person, name: person.name }]))
  const named = known.length > 0 ? known.slice(0, MAX_NAMED) : [{ ...typists[0], name: t('inbox.unknownActor') }]
  const overflow = typists.length - named.length
  const names =
    named.length === 2 && overflow === 0
      ? t('thread.typingNamePair', { first: named[0].name, second: named[1].name })
      : named.map((person) => person.name).join(t('thread.typingNameSeparator'))
  const label =
    overflow > 0
      ? t(overflow === 1 ? 'thread.typingManyOne' : 'thread.typingMany', { names, count: overflow })
      : t(named.length > 1 ? 'thread.typingPair' : 'thread.typing', { names })

  return (
    <div
      className={cn('flex w-fit items-center gap-2 py-1', className)}
      data-testid="typing-presence"
    >
      <div className="flex -space-x-1.5">
        {named.map((person) => (
          <PersonAvatar key={person.userId} person={person} size="sm" />
        ))}
      </div>
      {/* aria-hidden: the live region below is the single announcement. Without
      this the identical sentence sits twice in the accessibility tree and a screen
      reader reads the names, then reads them again. */}
      <span className="text-muted-foreground text-xs" aria-hidden="true">
        {label}
      </span>
      <WorkingDots className="text-muted-foreground" />
      <span className="sr-only" role="status" aria-live="polite">
        {label}
      </span>
    </div>
  )
}
