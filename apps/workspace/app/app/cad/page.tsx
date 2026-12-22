import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { CadEntry } from './cad-entry'

export default async function CadRoute(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isCadConnectorEnabled(session)) notFound()
    return <CadEntry />
  })
}
