import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { withTenant } from '@/lib/db/tenant-context'
import { extractableDocuments, type ExtractableDocument } from '@/lib/project-experience/readable-files'
import { findProjectInOrg } from '@/lib/projects/repository'
import { withoutFiledUnread } from '@/shared/config/project-formats'

interface FiledDocuments {
  readable: ExtractableDocument[]
  filedUnread: number
}

export async function filedDocuments(organizationId: string, projectId: string): Promise<FiledDocuments> {
  const project = await findProjectInOrg(projectId, organizationId)
  if (!project) throw new NotFoundError()
  const filed = await withTenant({ organizationId }, () => extractableDocuments(organizationId, projectId, project.collectionName))
  const readable = withoutFiledUnread(filed)
  return { readable, filedUnread: filed.length - readable.length }
}

export async function readableDocuments(organizationId: string, projectId: string): Promise<ExtractableDocument[]> {
  return (await filedDocuments(organizationId, projectId)).readable
}
