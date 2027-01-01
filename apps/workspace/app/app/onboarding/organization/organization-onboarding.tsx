'use client'

import { type JSX, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/adapters/auth/use-auth'
import { OrganizationSetup } from '@/features/onboarding/components/organization-setup'
import { TOUR_HOME } from '@/lib/onboarding/product-tour'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { HomeCountry } from '@/lib/organizations/home-country'

const HANDOFF_DELAY_MS = 1600

export function OrganizationOnboarding({ selfServeDisabled }: { selfServeDisabled: boolean }): JSX.Element {
  const t = useTranslations(onboardingCopy)
  const { user, signOut } = useAuth()
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [createdName, setCreatedName] = useState<string | null>(null)

  const create = async ({ name, homeCountry }: { name: string; homeCountry: HomeCountry }): Promise<void> => {
    setError(null)
    const response = await fetch('/api/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, homeCountry }),
    }).catch(() => null)

    if (!response) return setError(t('errors.unreachable'))
    if (response.status === 401) return setError(t('errors.signedOut'))
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      return setError(t(data.error === 'self-serve-disabled' ? 'errors.selfServeDisabled' : 'errors.createFailed'))
    }

    setCreatedName(name)
    router.prefetch(TOUR_HOME)
    setTimeout(() => router.replace(TOUR_HOME), HANDOFF_DELAY_MS)
  }

  return (
    <OrganizationSetup
      email={user?.email}
      selfServeDisabled={selfServeDisabled}
      createdName={createdName}
      error={error}
      onCreate={create}
      onSignOut={() => void signOut()}
    />
  )
}
