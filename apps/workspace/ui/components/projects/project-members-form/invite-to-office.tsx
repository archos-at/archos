'use client'

import { useState, type JSX } from 'react'
import { invitationRefusalOf } from '@/adapters/api/invitation-refusal'
import { sendInvitation } from '@/adapters/api/invitations-client'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { membersCopy } from '@/i18n/namespaces/members'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { InvitationRefusal } from '@/lib/organizations/invitation-wire'
import type { ProjectRole } from './member-types'

interface InviteToOfficeProps {
  email: string
  projectId: string
  roleSlug: ProjectRole
  onSending: (sending: boolean) => void
}

export function InviteToOffice({ email, projectId, roleSlug, onSending }: InviteToOfficeProps): JSX.Element {
  const t = useTranslations(membersCopy)
  const tOffice = useTranslations(organizationCopy)
  const [state, setState] = useState<'offered' | 'sending' | 'opens' | 'sent' | InvitationRefusal | 'failed'>('offered')

  const send = async (): Promise<void> => {
    setState('sending')
    onSending(true)
    try {
      const { projects } = await sendInvitation({ email, project: { id: projectId, roleSlug } })
      setState(projects.some(({ id }) => id === projectId) ? 'opens' : 'sent')
    } catch (error) {
      setState(invitationRefusalOf(error))
    } finally {
      onSending(false)
    }
  }

  if (state === 'opens' || state === 'sent') {
    return (
      <p role="status" className="text-sm" data-testid="office-invitation-sent">
        {t(`invite.office.${state}`, { email, role: t(`roles.${roleSlug}`) })}
      </p>
    )
  }
  const refused = state !== 'offered' && state !== 'sending'
  return (
    <div className="bg-muted flex flex-col gap-3 rounded-control p-3 sm:flex-row sm:items-center" data-testid="office-invitation-offer">
      <div className="min-w-0 flex-1 text-sm">
        <p>{t('invite.office.offer', { email, role: t(`roles.${roleSlug}`) })}</p>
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
