import type { JSX } from 'react'
import { type Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { asksFromPhone } from '@/lib/http/phone-request'
import { withPageSession } from '@/lib/auth/require-auth'
import { requireProjectAccess } from '@/lib/authz/projects'
import { can } from '@/lib/authz/decide'
import {
  isCollaborationEnabled,
  isInboundMailEnabled,
  isMailImportEnabled,
  isIfcModelsEnabled,
  isOfficeStandardsEnabled,
} from '@/lib/authz/feature-flags'
import { requireMailReviewer } from '@/lib/inbound-mail/access'
import { findProjectInOrg } from '@/lib/projects/repository'
import { listProjectFolders, projectRootAccess } from '@/lib/projects/folder-service'
import { withNewestRevision } from '@/lib/documents/shown-revision-links'
import { projectShelf } from '@/lib/documents/shelf'
import { listDocumentsPage } from '@/lib/documents/document-listing'
import { DOCUMENT_LEVEL_PAGE_SIZE } from '@/lib/documents/list-query'
import { resolveDocumentLifecyclePermissions } from '@/lib/documents/lifecycle-permissions'
import { toDocumentWireRows, toFolderWireRow } from '@/lib/documents/list-projection'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'
import { serverPlaceOf } from '../_server-place'
import { ProjectFilesClient } from './project-files-client'
import { isUuid } from '@/lib/ids'

interface FilesPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(navCopy)
  return { title: t('sections.files') }
}

export default async function FilesPage({ params, searchParams }: FilesPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    const { folder } = await searchParams
    const folderParam = typeof folder === 'string' ? folder.trim() : ''
    const seedLevel = folderParam === '' || isUuid(folderParam)
    const initialFolderId = folderParam === '' || !seedLevel ? null : folderParam
    await requireProjectAccess(session, id, 'project:view')

    const project = await findProjectInOrg(id, session.organizationId)

    if (!project) {
      notFound()
    }

    const showModels = isIfcModelsEnabled(session)

    const [initialFolders, { documents: firstLevel, nextCursor }] = await Promise.all([
      listProjectFolders(id, session),
      seedLevel
        ? listDocumentsPage(session, id, {
            level: { folderId: initialFolderId, sort: 'edited', dir: 'desc', limit: DOCUMENT_LEVEL_PAGE_SIZE },
          })
        : Promise.resolve<Awaited<ReturnType<typeof listDocumentsPage>>>({ documents: [], nextCursor: null }),
    ])

    const inboundMailEnabled =
      isInboundMailEnabled(session) && (await requireMailReviewer(session, id).then(() => true, () => false))
    const initialDocuments = await withNewestRevision(session, projectShelf(id), firstLevel)
    const [initialFiles, lifecyclePermissions, canManageFolderAccess, initialRootAccess, serverPlace] = await Promise.all([
      toDocumentWireRows(session, initialDocuments),
      resolveDocumentLifecyclePermissions(session, id),
      can(session, 'project:manage', { type: 'project', id }),
      projectRootAccess(session, id),
      serverPlaceOf(session, id).catch((error: unknown) => {
        console.error('[file-server] the linked folders could not be read for the files page:', error)
        return null
      }),
    ])

    return (
      <div className="contents" data-after-placeholder="">
        <ProjectFilesClient
          lifecyclePermissions={lifecyclePermissions}
          projectId={id}
          initialFolders={initialFolders.map(toFolderWireRow)}
          canManageFolderAccess={canManageFolderAccess}
          initialRootAccess={initialRootAccess}
          initialFiles={seedLevel ? initialFiles : undefined}
          initialNextCursor={nextCursor}
          initialFolderId={initialFolderId}
          initialPhone={asksFromPhone(await headers())}
          projectName={project.name}
          collectionName={project.collectionName}
          showModels={showModels}
          canCollaborate={isCollaborationEnabled(session)}
          currentUserId={session.userId}
          mailImportEnabled={isMailImportEnabled(session)}
          officeStandards={isOfficeStandardsEnabled(session)}
          inboundMailEnabled={inboundMailEnabled}
          serverPlace={serverPlace}
        />
      </div>
    )
  })
}
