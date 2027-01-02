'use client'

import { useState, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { OpenInvitationToOffice } from '@/lib/onboarding/open-invitations'
import { SetupHeading } from './organization-setup'

const WORKSPACE = '/app'
const SIGN_IN = '/api/auth/signin'

interface InvitedToOfficeProps {
  invitations: readonly OpenInvitationToOffice[]
  /** Left out where new organizations are not for everybody to create. */
  onCreateOwn?: () => void
}

/** For a person who signed in without the link of their invitation: the office that invited them, one press away. */
export function InvitedToOffice({ invitations, onCreateOwn }: InvitedToOfficeProps): JSX.Element {
  const t = useTranslations(onboardingCopy)
  const [joining, setJoining] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const join = async (invitationId: string): Promise<void> => {
    setError(null)
    setJoining(invitationId)
    const response = await fetch('/api/organizations/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitationId }),
    }).catch(() => null)
    if (response?.ok) {
      const { entered } = (await response.json()) as { entered: boolean }
      return window.location.assign(entered ? WORKSPACE : SIGN_IN)
    }
    setJoining(null)
    setError(t(refusalOf(response)))
  }

  return (
    <div>
      <SetupHeading eyebrow={t('invited.eyebrow')} title={t(invitations.length > 1 ? 'invited.titleSeveral' : 'invited.title')}>
        {t('invited.description', { email: invitations[0]?.email ?? '' })}
      </SetupHeading>

      <Arrival>
        {error && (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>{t('invited.errorTitle')}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </Arrival>

      <ul className="mt-6 space-y-3">
        {invitations.map(({ id, officeName }) => (
          <li key={id}>
            <Card className="flex-row items-center justify-between gap-4 px-5 py-4">
              <span id={`office-${id}`} className="min-w-0 break-words font-medium">
                {officeName}
              </span>
              <BusyButton
                id={`join-${id}`}
                aria-labelledby={`join-${id} office-${id}`}
                busy={joining === id}
                blocked={joining !== null && joining !== id}
                busyLabel={t('invited.joining')}
                data-attr="invited-office-join"
                onClick={() => void join(id)}
              >
                {t('invited.join')}
              </BusyButton>
            </Card>
          </li>
        ))}
      </ul>

      {onCreateOwn && (
        <Button type="button" variant="ghost" size="sm" className="mt-4 -ml-3" disabled={joining !== null} data-attr="invited-office-create-own" onClick={onCreateOwn}>
          {t('invited.createOwn')}
        </Button>
      )}
    </div>
  )
}

function refusalOf(response: Response | null) {
  if (!response) return 'invited.unreachable'
  if (response.status === 401) return 'errors.signedOut'
  if (response.status === 404 || response.status === 409) return 'invited.noLongerOpen'
  return 'invited.joinFailed'
}
