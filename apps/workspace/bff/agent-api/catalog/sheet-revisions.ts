import { z } from 'zod'
import { revisionQuestionAnswerSchema } from '@/lib/documents/document-wire'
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
      '(`dueOn` open, `closedAt` closed, null none) and what it `brought`: `changes` the differences its comparison found, ' +
      'as document-revision-get `view: changes` counts them.',
    method: 'GET',
    path: '/api/documents/[id]/revisions',
    params: documentParams,
    query: sheetRevisionsQuerySchema,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/revisions/route'),
  },
  {
    name: 'document-revision-state-get',
    domain: 'review',
    links: 'document',
    summary: 'Read one revision of a sheet as it stood',
    description:
      'Its review read-only and its items as of `asOf` (null: now): `state`, `closedHow`, `closedInRevision`. `annotationId` is an issue-get id.',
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
  {
    name: 'document-revision-question-get',
    domain: 'review',
    links: 'document',
    summary: 'Read whether a document looks like the next revision of another',
    description:
      'The question to put to the person once, or null: the earlier document it likely replaces (`older`), why (`basis`, `reason`; ' +
      '`upload` when the person chose it at the upload and that link did not go through) and ' +
      'the `sheets` one answer covers: every unconfirmed pair of this sheet and of the others in its upload, `series` counting the revisions of each and naming the newest. ' +
      '`doubts` says what clashes in what was read: tell the person, never settle it yourself. ' +
      'Null once linked or refused, and for anyone who cannot link both.',
    method: 'GET',
    path: '/api/documents/[id]/revision-question',
    params: documentParams,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/revision-question/route'),
  },
  {
    name: 'document-revision-question-answer',
    domain: 'review',
    links: 'document',
    summary: 'Answer whether a document is the next revision of another',
    description:
      'Ask the person first. `yes` links every sheet of document-revision-get `view: question`, which compares them and carries open annotations; ' +
      '`no` refuses the pairs of this sheet; `reversed`, where `reversible`, links the other way round. ' +
      'To undo, link each `answered` pair with `linked: false, reopen: true`. `answered` names the pairs it settled, `skipped` the sheets another reason kept, ' +
      '`revisions` the revision facts of both documents of each settled pair; nothing to ask answers empty lists.',
    method: 'POST',
    path: '/api/documents/[id]/revision-question',
    params: documentParams,
    body: revisionQuestionAnswerSchema,
    load: () => import('@/app/api/documents/[id]/revision-question/route'),
  },
] as const satisfies readonly AgentOperation[]
