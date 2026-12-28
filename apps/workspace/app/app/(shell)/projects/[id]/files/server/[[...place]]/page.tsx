import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ServerFolderPage } from '@/features/file-server'
import { getTranslations } from '@/i18n/server'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { withPageSession } from '@/lib/auth/require-auth'
import { can } from '@/lib/authz/decide'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findProjectInOrg } from '@/lib/projects/repository'
import { serverPlaceOf } from '../../_server-place'

interface ServerPageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(fileServerCopy)
  return { title: t('place.title') }
}

export default async function ServerPage({ params }: ServerPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const [project, place, mayKeep] = await Promise.all([
      findProjectInOrg(id, session.organizationId),
      serverPlaceOf(session, id),
      can(session, 'project:documents:write', { type: 'project', id }),
    ])
    if (!project || !place) notFound()
    return <ServerFolderPage projectId={id} projectName={project.name} place={place} mayKeep={mayKeep} />
  })
}
