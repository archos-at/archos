'use client'

import type { JSX } from 'react'
import { AtSign, Users } from 'lucide-react'

import { AvatarStack, type AvatarStackPerson } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { cn } from '@/lib/utils'
import type { Addressee } from '../lib/composer-routing'

export interface AddresseeIndicatorProps {
  addressee: Pick<Addressee, 'mode' | 'humans' | 'agentTagged'>
  onMentionSomeone?: () => void
  className?: string
}

export function AddresseeIndicator({
  addressee: { mode, humans, agentTagged },
  onMentionSomeone,
  className,
}: AddresseeIndicatorProps): JSX.Element {
  const t = useTranslations(collaborationCopy)

  const names = [...humans.map((mention) => mention.display), ...(agentTagged ? [t('mentions.picker.agentName')] : [])]

  const label =
    mode === 'agent'
      ? null
      : mode === 'thread'
        ? t('mentions.addressee.toThread')
        : names.length === 1
          ? t('mentions.addressee.toPerson', { name: names[0] })
          : t('mentions.addressee.toPeople', { names: names.join(', ') })

  const people: AvatarStackPerson[] = humans.map((mention) => ({
    userId: mention.targetId,
    name: mention.display,
  }))

  return (
    <p
      data-testid="composer-addressee"
      data-mode={mode}
      role={label ? 'status' : undefined}
      aria-label={label ? t('mentions.addressee.ariaLabel', { label }) : undefined}
      className={cn(
        'inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground',
        label ? 'order-last basis-full pt-0.5' : 'order-1',
        className,
      )}
    >
      {people.length > 0 && <AvatarStack people={people} size="sm" max={3} />}
      {mode === 'thread' && <Users className="size-3.5 shrink-0 opacity-70" aria-hidden />}
      {label && <span className="min-w-0 truncate">{label}</span>}

      {/* A quiet press like „Aufwand“ beside it: the dotted underline is a reference's in the text. */}
      {mode === 'agent' && !agentTagged && onMentionSomeone && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="composer-mention-offer"
          data-attr="mention-someone-open"
          title={t('mentions.addressee.mentionSomeone')}
          onClick={onMentionSomeone}
          className="arrives text-muted-foreground -ml-2 shrink-0 gap-1 rounded-control px-2 text-xs font-medium"
        >
          <AtSign className="size-3.5 shrink-0" aria-hidden />
          {/* Folds to the `@` where the composer card is under 28rem (a phone), so
              the offer shares the row with the actions; the name stays for the
              screen reader, and the title for a pointer. */}
          <span className="sr-only @md:not-sr-only">{t('mentions.addressee.mentionSomeone')}</span>
        </Button>
      )}
    </p>
  )
}
