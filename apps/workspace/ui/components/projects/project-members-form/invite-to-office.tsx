'use client'

import { useState, type JSX } from 'react'
import { invitationRefusalOf } from '@/adapters/api/invitation-refusal'
import { sendInvitation } from '@/adapters/api/invitations-client'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { FieldError } from '@/components/ui/field'
import { useLocale, useTranslations } from '@/i18n'
import { membersCopy } from '@/i18n/namespaces/members'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { InvitationRefusal } from '@/lib/organizations/invitation-wire'

export function InviteToOffice({ email }: { email: string }): JSX.Element {
  const t = useTranslations(membersCopy)
  const tOffice = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const [state, setState] = useState<'offered' | 'sending' | 'sent' | InvitationRefusal | 'failed'>('offered')

  const send = async (): Promise<void> => {
    setState('sending')
    try {
      await sendInvitation({ email, locale })
      setState('sent')
    } catch (error) {
      setState(invitationRefusalOf(error))
    }
  }

  if (state === 'sent' || state === 'already-invited') {
    return (
      <p role="status" className="text-sm" data-testid="office-invitation-sent">
        {t(state === 'sent' ? 'invite.office.sent' : 'invite.office.alreadyInvited', { email })}
      </p>
    )
  }
  const refused = state !== 'offered' && state !== 'sending'
  return (
    <div className="bg-muted flex flex-col gap-3 rounded-control p-3 sm:flex-row sm:items-center" data-testid="office-invitation-offer">
      <div className="min-w-0 flex-1 text-sm">
        <p>{t('invite.office.offer', { email })}</p>
        <Arrival>
          {refused && <FieldError>{tOffice(`invite.errors.${state}`)}</FieldError>}
        </Arrival>
      </div>
      {(!refused || state === 'failed') && (
        <BusyButton
          type="button"
          variant="secondary"
          size="sm"
          busy={state === 'sending'}
          busyLabel={t('invite.office.sending')}
          onClick={() => void send()}
          data-attr="project-member-invite-office"
        >
          {t('invite.office.send')}
        </BusyButton>
      )}
    </div>
  )
}
