import { z } from 'zod'
import { OLDER_REVISION_CHOICES, sheetRevisionsQuerySchema } from '@/lib/documents/sheet-revisions-wire'
import type { AgentOperation } from '../operation'
import { uploadBodySchemaWith } from '../upload-wire'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

export const sheetRevisionOperations = [
  {
    name: 'document-revision-list',
    domain: 'review',
    links: 'document',
    summary: 'List the revisions of a sheet',
    description:
      'Newest first: `number`, `current`, the title block `code` and `issuedOn` (null when unread), uploader, its review ' +
      '(`dueOn` open, `closedAt` closed, null none) and what it `brought`.',
    method: 'GET',
    path: '/api/documents/[id]/revisions',
    params: documentParams,
    query: sheetRevisionsQuerySchema,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/revisions/route'),
  },
  {
    name: 'document-revision-get',
    domain: 'review',
    links: 'document',
    summary: 'Read one revision of a sheet as it stood',
    description:
      'Its review read-only and its items as of `asOf` (null: now): `state`, `closedHow`, `closedInRevision`. `annotationId` is an annotation-list id.',
    method: 'GET',
    path: '/api/documents/[id]/revisions/[versionId]',
    params: documentParams.extend({ versionId: z.string() }),
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/revisions/[versionId]/route'),
  },
  {
    name: 'document-revision-upload',
    domain: 'review',
    links: 'document',
    summary: 'Upload a file as the next revision of a sheet',
    description:
      'One file in `files[0]`, kept under the sheet’s name. A title block older than the current one answers 409 ' +
      '`older_title_block` with both readings: ask the person, then send `olderRevision: accept`.',
    method: 'POST',
    path: '/api/documents/[id]/revisions',
    params: documentParams,
    body: uploadBodySchemaWith({
      olderRevision: z.enum(OLDER_REVISION_CHOICES).optional().describe('Default warn.'),
    }),
    bodyEncoding: 'multipart',
    load: () => import('@/app/api/documents/[id]/revisions/route'),
  },
] as const satisfies readonly AgentOperation[]
