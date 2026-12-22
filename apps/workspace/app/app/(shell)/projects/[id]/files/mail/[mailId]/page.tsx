import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { getTranslations } from '@/i18n/server'
import { InboundMailWorkspace } from '@/features/inbound-mail/components/inbound-mail-workspace'
import { loadInboundMailPage } from '../_page-data'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'

interface InboundMailDetailPageProps {
  params: Promise<{ id: string; mailId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(inboundMailCopy)
  return { title: t('title') }
}

export default async function InboundMailDetailPage({ params, searchParams }: InboundMailDetailPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id, mailId } = await params
    const data = await loadInboundMailPage(session, id, await searchParams, mailId)
    return (
      <InboundMailWorkspace
        projectId={id}
        projectName={data.projectName}
        projectClosed={data.projectClosed}
        folders={data.folders}
        status={data.status}
        outcome={data.outcome}
        initialQuery={data.query}
        initialList={data.list}
        initialAddress={data.address}
        initialListFailed={data.list === null}
        mailId={mailId}
        initialMail={data.mail}
      />
    )
  })
}
