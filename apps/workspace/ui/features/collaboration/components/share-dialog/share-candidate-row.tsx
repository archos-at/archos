'use client'

import { useState, type JSX } from 'react'
import { UserPlus } from 'lucide-react'

import { ReceiptGlyph, ReceiptWord } from '@/components/motion/swap'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { cn } from '@/lib/utils'
import type { UseSharingResult } from '../../hooks/use-sharing'
import { isBlocked } from '../../lib/share-rules'
import type { InviteRow } from './use-invite-list'

interface ShareCandidateRowProps extends InviteRow {
  grant: UseSharingResult['grant']
}

export function ShareCandidateRow({ candidate, invited, grant }: ShareCandidateRowProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [sending, setSending] = useState(false)

  const invite = async (): Promise<void> => {
    if (sending || invited) return
    setSending(true)
    await grant(candidate.person.userId)
    setSending(false)
  }

  return (
    <li
      data-testid="share-candidate"
      data-blocked={isBlocked(candidate) || undefined}
      data-invited={invited || undefined}
      className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors duration-snap ease-out hover:bg-hover motion-reduce:transition-none"
    >
      <PersonAvatar person={candidate.person} size="md" />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'truncate text-sm font-medium',
            isBlocked(candidate)
              ? 'text-foreground/70'
              : 'text-foreground',
          )}
        >
          {candidate.person.name}
        </p>
        {/* The email tells two people of the same name apart, so a blocked row keeps it too. */}
        <p className="truncate text-xs text-muted-foreground">
          {candidate.person.email ?? ''}
        </p>
        {/* Not in the project is one sentence for the whole list
            (below). This one is per person and exact: it is
            what the owner decided the row says, and it never
            names the folder — the sharer may not read it. */}
        {candidate.lacksFolderAccess === true && (
          <p
            data-testid="share-candidate-lacks-folder"
            className="text-xs leading-snug text-muted-foreground"
          >
            {t('sharing.invite.lacksFolderAccess')}
          </p>
        )}
      </div>
      {candidate.needsProjectAccess && !invited ? (
        <Chip variant="muted" size="sm" className="shrink-0 font-normal">
          {t('sharing.invite.needsProjectAccess')}
        </Chip>
      ) : candidate.lacksFolderAccess === true && !invited ? (
        <Chip variant="muted" size="sm" className="shrink-0 font-normal">
          {t('sharing.invite.lacksFolderAccessBadge')}
        </Chip>
      ) : (
        <Button
          variant={invited ? 'ghost' : 'secondary'}
          size="sm"
          className={cn(
            'shrink-0 gap-1.5 aria-busy:opacity-60',
            invited && 'cursor-default text-muted-foreground hover:bg-transparent hover:text-muted-foreground active:scale-100',
          )}
          aria-busy={sending || undefined}
          aria-disabled={sending || invited}
          tabIndex={invited ? -1 : undefined}
          aria-label={`${t(invited ? 'sharing.invite.done' : 'sharing.invite.submit')}: ${candidate.person.name}`}
          onClick={() => void invite()}
          data-attr="share-invite-add"
        >
          <ReceiptGlyph done={invited} checkClassName="size-3.5">
            <UserPlus className="size-3.5" aria-hidden />
          </ReceiptGlyph>
          <ReceiptWord done={invited} word={t('sharing.invite.submit')} doneWord={t('sharing.invite.done')} />
        </Button>
      )}
    </li>
  )
}
