import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isInboundMailEnabled, isProjectKnowledgePageEnabled } from '@/lib/authz/feature-flags'
import { requireMailReviewer } from '@/lib/inbound-mail/access'
import { getInboundMailAddress } from '@/lib/inbound-mail/address-service'
import { listProjectUploadHistory } from '@/lib/upload-batches/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { resolveProjectSettingsAccess } from '@/lib/projects/settings-access'
import { DocumentsSettings } from '@/features/projects/components/settings/documents-settings'
import { InboundMailAddressCard } from '@/features/inbound-mail/components/inbound-mail-address'
import type { AddressState } from '@/features/inbound-mail/hooks/use-inbound-mail-address'
import type { FirstUploads } from '@/features/uploads'
import { getTranslations } from '@/i18n/server'
import { settingsCopy } from '@/i18n/namespaces/settings'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(settingsCopy)
  return { title: t('project.nav.documents') }
}

export default async function ProjectDocumentsSettingsPage({
  params,
}: PageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')

    const [access, firstUploads, mail] = await Promise.all([
      resolveProjectSettingsAccess(session, id),
      firstUploadsOf(session, id),
      isInboundMailEnabled(session) ? projectMailOf(session, id) : null,
    ])

    return (
      <DocumentsSettings
        projectId={id}
        currentUserId={session.userId}
        canReindex={access.writeDocuments}
        showKnowledgeLink={isProjectKnowledgePageEnabled(session)}
        firstUploads={firstUploads}
        inboundMailAddress={mail ? <InboundMailAddressCard projectId={id} projectName={mail.projectName} initial={mail.address} /> : undefined}
      />
    )
  })
}

async function firstUploadsOf(session: AuthorizedSession, projectId: string): Promise<FirstUploads> {
  try {
    const { uploads, nextCursor } = await listProjectUploadHistory(session, projectId)
    return { uploads: uploads.map(({ files: _files, moreFiles: _more, ...entry }) => entry), nextCursor }
  } catch (error) {
    console.error('[uploads] the history could not be read for the settings:', error)
    return null
  }
}

async function projectMailOf(session: AuthorizedSession, projectId: string): Promise<{ projectName: string; address: AddressState } | null> {
  const reviews = await requireMailReviewer(session, projectId).then(() => true, () => false)
  if (!reviews) return null
  const [project, address] = await Promise.all([
    findProjectInOrg(projectId, session.organizationId),
    getInboundMailAddress(session, projectId).then(
      (view): AddressState => ({ kind: 'ready', address: view }),
      (error: unknown): AddressState => {
        console.error('[inbound-mail] the address could not be read:', error)
        return { kind: 'error' }
      }
    ),
  ])
  return project && { projectName: project.name, address }
}
