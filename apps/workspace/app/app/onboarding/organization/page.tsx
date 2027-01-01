import type { JSX } from 'react'
import { connection } from 'next/server'
import { selfServeDisabled } from '@/lib/organizations/self-serve'
import { OrganizationOnboarding } from './organization-onboarding'

export default async function OrganizationOnboardingPage(): Promise<JSX.Element> {
  await connection()
  return <OrganizationOnboarding selfServeDisabled={selfServeDisabled()} />
}
