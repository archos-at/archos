'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { invitationRefusalOf } from '@/adapters/api/invitation-refusal'
import { resendInvitation, withdrawInvitation } from '@/adapters/api/invitations-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { membersCopy } from '@/i18n/namespaces/members'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { formatDate } from '@/lib/format'
import type { OrganizationInvitation } from '@/lib/organizations/invitation-wire'

interface OpenInvitationProps {
  invitation: OrganizationInvitation
  roleName: string
  onChanged: () => Promise<void>
}

export function OpenInvitation({ invitation, roleName, onChanged }: OpenInvitationProps): JSX.Element {
  const t = useTranslations(organizationCopy)
  const tMembers = useTranslations(membersCopy)
  const tCommon = useTranslations(commonCopy)
  const { locale } = useLocale()
  const [resending, setResending] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const { id, email, expired, expiresAt, projects } = invitation

  const change = async (work: () => Promise<void>, done: string): Promise<void> => {
    try {
      await work()
      toast.success(done)
    } catch (error) {
      const refusal = invitationRefusalOf(error)
      toast.error(refusal === 'failed' ? t('invite.changeFailed') : t(`invite.errors.${refusal}`))
    }
    await onChanged()
  }

  const resend = async (): Promise<void> => {
    setResending(true)
    await change(() => resendInvitation(id), t('invite.resent', { email }))
    setResending(false)
  }

  const withdraw = async (): Promise<void> => {
    await change(() => withdrawInvitation(id), t('invite.withdrawn', { email }))
    setWithdrawing(false)
  }

  return (
    <Item as="li" className="flex-wrap" data-testid="open-invitation">
      <ItemContent className="basis-64">
        <ItemTitle>{email}</ItemTitle>
        <ItemDescription>
          {t(expired ? 'invite.expiredLine' : 'invite.openLine', { role: roleName, date: formatDate(expiresAt, locale) })}
        </ItemDescription>
        {projects.length > 0 && (
          <ItemDescription className="break-words whitespace-normal">
            {t('invite.openProjects', {
              projects: projects.map((project) => `${project.name} (${tMembers(`roles.${project.roleSlug}`)})`).join(', '),
            })}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions className="ml-0 sm:ml-auto">
        {!expired && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('invite.withdrawFor', { email })}
            onClick={() => setWithdrawing(true)}
            data-attr="invitation-withdraw"
          >
            {t('invite.withdraw')}
          </Button>
        )}
        <BusyButton
          type="button"
          variant="secondary"
          size="sm"
          busy={resending}
          busyLabel={t('invite.resending')}
          aria-label={t('invite.resendFor', { email })}
          onClick={() => void resend()}
          data-attr="invitation-resend"
        >
          {t('invite.resend')}
        </BusyButton>
      </ItemActions>
      <ConfirmDialog
        open={withdrawing}
        onOpenChange={setWithdrawing}
        title={t('invite.withdrawTitle')}
        description={t('invite.withdrawBody', { email })}
        confirmLabel={t('invite.withdraw')}
        cancelLabel={tCommon('actions.cancel')}
        onConfirm={withdraw}
      />
    </Item>
  )
}
