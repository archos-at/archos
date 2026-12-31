import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { ServerFolderPage } from '@/features/file-server'
import { getTranslations } from '@/i18n/server'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { withPageSession } from '@/lib/auth/require-auth'
import { requireProjectAccess } from '@/lib/authz/projects'
import { serverPlaceOf } from '../../_server-place'

interface ServerPageProps {
  params: Promise<{ id: string; place?: string[] }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(fileServerCopy)
  return { title: t('place.title') }
}

export default async function ServerPage({ params }: ServerPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id, place: steps } = await params
    if (!steps) redirect(`/app/projects/${encodeURIComponent(id)}/files`)
    await requireProjectAccess(session, id, 'project:view')
    const place = await serverPlaceOf(session, id)
    if (!place) notFound()
    return <ServerFolderPage projectId={id} place={place} />
  })
}
