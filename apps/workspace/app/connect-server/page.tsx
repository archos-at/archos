import type { JSX } from 'react'
import { type Metadata } from 'next'
import { ConnectByLink } from '@/features/file-server/components/connect-by-link'
import { getTranslations } from '@/i18n/server'
import { fileServerCopy } from '@/i18n/namespaces/file-server'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(fileServerCopy)
  return { title: t('connect.title'), referrer: 'no-referrer' }
}

export default async function ConnectServerPage({ searchParams }: { searchParams: Promise<{ download?: string | string[] }> }): Promise<JSX.Element> {
  return <ConnectByLink downloadFailed={(await searchParams).download === 'failed'} />
}
