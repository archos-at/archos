import { z } from 'zod'
import { pagePictureParamsSchema, pagePictureQuerySchema } from '@/lib/documents/page-picture-wire'
import { archiveRequestSchema } from '@/lib/documents/lifecycle-types'
import { byNameRequestSchema } from '@/lib/documents/by-name-types'
import {
  documentDownloadQuerySchema,
  documentFileQuerySchema,
  documentSummaryQuerySchema,
  moveDocumentSchema,
  renameDocumentSchema,
  updateTagsSchema,
} from '@/lib/documents/document-wire'
import { nameProbeRequestSchema } from '@/lib/documents/name-probe-types'
import { startDocumentBinRunSchema } from '@/lib/projects/document-bin-runs/types'
import { resolveDocumentMoveRunSchema, startDocumentMoveRunSchema } from '@/lib/projects/document-move-runs/types'
import { resolveDocumentCopyRunSchema, startDocumentCopyRunSchema } from '@/lib/projects/document-copy-runs/types'
import { DOCUMENT_STATUSES } from '@/lib/documents/document-status'
import { SHELF_SCOPES } from '@/lib/documents/shelf-scope'
import { linkImportRequestSchema } from '@/lib/documents/link-import-wire'
import { stagedFileIdField, stagedFileNameField, uploadLinkRequestSchema } from '@/lib/documents/upload-link-wire'
import { OLDER_REVISION_CHOICES } from '@/lib/documents/sheet-revisions-wire'
import { workspaceSearchOperations } from './workspace-search-operations'
import type { AgentOperation } from '../operation'
import { MAX_UPLOAD_BYTES, documentUploadFields, uploadBodySchemaWith, uploadConflictField } from '../upload-wire'
import { PRODUCT_NAME } from '@/lib/brand'
import { fileRunParams } from './file-run-params'

const documentParams = z.object({
  id: z.string().describe('The document id, from document-list or workspace-search.'),
})


const SIZE_NOTE = `Up to ${MAX_UPLOAD_BYTES / (1024 * 1024)} MiB per call through the agent door; the document limit of the office applies too.`

const revisionOfField = z
  .string()
  .optional()
  .describe('The id of the older document this file is the new revision of; the service checks the pair.')
const uploadBody = uploadBodySchemaWith({
  scope: z.enum(SHELF_SCOPES).optional(),
  projectId: z.string().optional(),
  folderId: z.string().optional().describe('From folder-list; omit for the root.'),
  revisionOf: revisionOfField,
  olderRevision: z
    .enum(OLDER_REVISION_CHOICES)
    .optional()
    .describe('Default accept; warn answers 409 older_title_block for an older title block.'),
  originConversationId: z.string().max(128).optional().describe('Set by the server to your conversation; a value you send is replaced.'),
  stagedFileId: stagedFileIdField.optional(),
  name: stagedFileNameField.optional(),
  ...documentUploadFields,
  ...uploadConflictField,
}, { file: 'optional' })
const projectUploadExample = {
  body: {
    files: [{ name: 'site-notes.txt', mimeType: 'text/plain', contentBase64: 'U2l0ZSB2aXNpdCAyMSBPY3RvYmVy' }],
    fields: { projectId: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11' },
  },
}
const stagedUploadExample = {
  body: {
    fields: { projectId: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11', stagedFileId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b', name: 'Grundriss EG.pdf' },
  },
}
const sessionUploadBody = uploadBodySchemaWith({
  conversationId: z
    .string()
    .min(1)
    .describe('The conversation the file is attached to (`s_` plus a UUID with underscores), from conversation-get `view: list`.'),
  projectId: z.string().optional().describe('The project of the conversation, only used when the conversation is created by this call.'),
  ...documentUploadFields,
})

export const documentsOperations = [
  {
    name: 'document-get',
    domain: 'documents',
    links: 'document',
    summary: 'Read one document’s listing row',
    description:
      'One document by id, as the shelf lists it: name, folder, tags, reading status, version summary and `projectId` ' +
      '(null on the office shelf). ' +
      'Follow its reading with document-get `view: status`.',
    method: 'GET',
    path: '/api/documents/[id]',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/route'),
  },
  {
    name: 'document-rename',
    domain: 'documents',
    summary: 'Rename a document',
    description:
      'Set the name ' + PRODUCT_NAME + ' shows for a document (`displayName`); `null` clears it so the file name shows again. ' +
      'The stored file name never changes. Needs write access to the document’s project or shelf.',
    method: 'PATCH',
    path: '/api/documents/[id]',
    params: documentParams,
    body: renameDocumentSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/route'),
  },
  {
    name: 'document-delete',
    domain: 'documents',
    summary: 'Permanently delete a project document',
    description:
      'Erases a project document, its versions and its indexed text permanently. This cannot be undone, and a legal hold refuses ' +
      'it with a 409. To delete it restorably, use `act: bin`; to only take it out of the working set, `act: archive`.',
    method: 'DELETE',
    path: '/api/documents/[id]',
    params: documentParams,
    destructive: true,
    load: () => import('@/app/api/documents/[id]/route'),
  },
  {
    name: 'document-bin',
    domain: 'documents',
    summary: 'Move a document to its shelf’s bin',
    description:
      'Deletes a document of a project, the office shelf or the caller’s own shelf restorably: out of every listing and every answer, ' +
      'in its shelf’s bin until `purgeAfter`. The pages inside a page, at every depth, go with it (`subpages` counts them); one the ' +
      'caller may not delete stays, one level up, named in `stayed`: tell the person both. Undo with `act: restore`. A norm leaves through the base knowledge, and a legal hold refuses it (each 409).',
    method: 'POST',
    path: '/api/documents/[id]/bin',
    params: documentParams,
    destructive: true,
    load: () => import('@/app/api/documents/[id]/bin/route'),
  },
  {
    name: 'document-restore',
    domain: 'documents',
    summary: 'Restore a deleted document from the bin',
    description:
      'Undoes `act: bin`: brings it back to the folder it came from, and reads it again. A page brings the pages that went with it (`subpages`). ' +
      'Refused (409): one that went with its folder, or lay in one with its own access list that is deleted too (`details.folderId`: folder-change `act: restore`) or with the page it lies in (`details.documentId`: restore that).',
    method: 'POST',
    path: '/api/documents/[id]/restore',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/restore/route'),
  },
  {
    name: 'document-bin-terms-get',
    domain: 'documents',
    summary: 'Read until when files deleted now stay restorable',
    description:
      'The date (`restorableUntil`) a file deleted now stays in the bin of its shelf; after it, the bin deletes it for good.',
    method: 'GET',
    path: '/api/documents/bin-runs',
    load: () => import('@/app/api/documents/bin-runs/route'),
  },
  {
    name: 'document-bin-run-start',
    domain: 'documents',
    summary: 'Delete several documents and folders of one shelf at once',
    description:
      'Starts a run that moves the given documents (`documentIds`) and folders (`folderIds`, each with everything in it), all of one ' +
      'shelf, to that shelf’s bin, one by one on the server; a person’s own shelf has a bin of its own. Answers at once with the run in ' +
      '`binning`; follow it with file-run-get `kind: bin`. Files the caller may not delete are listed in `refused` with their reason, ' +
      'never skipped silently. The pages inside a page go with it. Undo with file-run-change `act: undo-bin`.',
    method: 'POST',
    path: '/api/documents/bin-runs',
    body: startDocumentBinRunSchema,
    destructive: true,
    load: () => import('@/app/api/documents/bin-runs/route'),
  },
  {
    name: 'document-bin-run-get',
    domain: 'documents',
    summary: 'Read one multi-document delete run',
    description:
      'The run’s `status` (binning, binned, restoring, restored, failed), `done` of `total`, the documents `binned`, those ' +
      '`refused` with a reason, `subpages` (pages gone with the page they lie in), and `restorableUntil`. Only its starter reads it.',
    method: 'GET',
    path: '/api/documents/bin-runs/[runId]',
    params: fileRunParams('bin'),
    spansProjects: 'always',
    load: () => import('@/app/api/documents/bin-runs/[runId]/route'),
  },
  {
    name: 'document-bin-run-restore',
    domain: 'documents',
    summary: 'Undo a multi-document delete',
    description:
      'Brings every document a run moved to the bin back to the folder it came from; answers at once with the run in ' +
      '`restoring`, follow it with file-run-get `kind: bin`.',
    method: 'POST',
    path: '/api/documents/bin-runs/[runId]/restore',
    params: fileRunParams('bin'),
    load: () => import('@/app/api/documents/bin-runs/[runId]/restore/route'),
  },
  {
    name: 'document-move-run-start',
    domain: 'documents',
    summary: 'Move several documents and folders of one shelf at once',
    description:
      'Starts a run moving `items` (`{ kind: document | folder, id }`, one shelf) into folder `folderId` (null: top' +
      ' level), one by one: a folder with everything below it. Answers at once in `moving`; follow with ' +
      'file-run-get `kind: move`. A folder into itself or below itself, and what the caller may not move, is in ' +
      '`refused` with the reason; name clashes are in `conflicts`, for file-run-change `act: resolve-move`. A folder move that changes who can open it ' +
      'needs the person’s own yes. Undo: ' +
      'file-run-change `act: undo-move`.',
    method: 'POST',
    path: '/api/documents/move-runs',
    body: startDocumentMoveRunSchema,
    load: () => import('@/app/api/documents/move-runs/route'),
  },
  {
    name: 'document-move-run-get',
    domain: 'documents',
    summary: 'Read one multi-item move run',
    description:
      'The run’s `status` (moving, moved, returning, returned, failed), the items `moved`, those `refused` with a reason, the ' +
      'name `conflicts` that wait for an answer, the documents `skipped`, and after an undo what was `returned`. Only its starter reads it.',
    method: 'GET',
    path: '/api/documents/move-runs/[runId]',
    params: fileRunParams('move'),
    spansProjects: 'always',
    load: () => import('@/app/api/documents/move-runs/[runId]/route'),
  },
  {
    name: 'document-move-run-resolve',
    domain: 'documents',
    summary: 'Answer the name conflicts of a multi-item move',
    description:
      'For each document of the run’s `conflicts`, `replace` (it becomes the new version of the document holding the name), ' +
      '`keep_both` (it moves under the free name the conflict suggests) or `skip` (it stays). Answers at once with the run in ' +
      '`moving` while answered documents move; follow it with file-run-get `kind: move`.',
    method: 'POST',
    path: '/api/documents/move-runs/[runId]/resolve',
    params: fileRunParams('move'),
    body: resolveDocumentMoveRunSchema,
    load: () => import('@/app/api/documents/move-runs/[runId]/resolve/route'),
  },
  {
    name: 'document-move-run-undo',
    domain: 'documents',
    summary: 'Undo a multi-item move',
    description:
      'Moves every item a run moved back to the folder it came from; a document that replaced another as its new version stays. ' +
      'Answers at once with the run in `returning`; follow it with file-run-get `kind: move`. What cannot go back is in `returnFailed`.',
    method: 'POST',
    path: '/api/documents/move-runs/[runId]/undo',
    params: fileRunParams('move'),
    load: () => import('@/app/api/documents/move-runs/[runId]/undo/route'),
  },
  {
    name: 'document-copy-run-start',
    domain: 'documents',
    summary: 'Copy one or several documents of one shelf into a folder of the same or another shelf',
    description:
      'Starts a run copying `documentIds` and `folderIds` (one shelf) into folder `folderId` (null: top level) of ' +
      'shelf `target`: another project, the office shelf or the caller’s own; without it, the same shelf. Needs ' +
      'read on every item and write on the target; a licensed standard never leaves the office shelf. Each copy is ' +
      'a new document, read again; versions, annotations and review state stay with the original; a copy into its ' +
      'own folder is named „<name> (Kopie)“, numbered when that is taken. Answers at once in `copying`; follow with' +
      ' file-run-get `kind: copy`. What the caller may not read or write is in `refused`; name clashes in `conflicts`, ' +
      'for file-run-change `act: resolve-copy`. Undo: file-run-change `act: undo-copy`, which deletes the copies.',
    method: 'POST',
    path: '/api/documents/copy-runs',
    body: startDocumentCopyRunSchema,
    load: () => import('@/app/api/documents/copy-runs/route'),
  },
  {
    name: 'document-copy-run-get',
    domain: 'documents',
    summary: 'Read one copy run',
    description:
      'The run’s `status` (copying, copied, removing, removed, failed), the documents `copied` with the id of each copy (`copyId`), ' +
      'those `refused` with a reason, the name `conflicts` that wait for an answer, the documents `skipped`, and after an undo the ' +
      'copies `removed`. Only its starter reads it.',
    method: 'GET',
    path: '/api/documents/copy-runs/[runId]',
    params: fileRunParams('copy'),
    spansProjects: 'always',
    load: () => import('@/app/api/documents/copy-runs/[runId]/route'),
  },
  {
    name: 'document-copy-run-resolve',
    domain: 'documents',
    summary: 'Answer the name conflicts of a copy run',
    description:
      'For each document of the run’s `conflicts`, `replace` (the copy becomes the new version of the document holding the name), ' +
      '`keep_both` (the copy is stored under the free name the conflict suggests) or `skip` (no copy). Answers at once with the run ' +
      'in `copying` while the answered documents are copied; follow it with file-run-get `kind: copy`.',
    method: 'POST',
    path: '/api/documents/copy-runs/[runId]/resolve',
    params: fileRunParams('copy'),
    body: resolveDocumentCopyRunSchema,
    load: () => import('@/app/api/documents/copy-runs/[runId]/resolve/route'),
  },
  {
    name: 'document-copy-run-undo',
    domain: 'documents',
    summary: 'Undo a copy run',
    description:
      'Deletes every copy the run made for good, not into the bin, also one changed since; a copy that replaced another document as its new version stays. Answers at once with the ' +
      'run in `removing`; follow it with file-run-get `kind: copy`. What could not be deleted is in `removeFailed`.',
    method: 'POST',
    destructive: true,
    path: '/api/documents/copy-runs/[runId]/undo',
    params: fileRunParams('copy'),
    load: () => import('@/app/api/documents/copy-runs/[runId]/undo/route'),
  },
  {
    name: 'document-move',
    domain: 'documents',
    summary: 'Move a document to another folder',
    description:
      'File a document in a folder (`folderId`, from folder-list) or at its shelf’s root with `folderId: null`. ' +
      'Needs write access on the document and on the target folder.',
    method: 'PATCH',
    path: '/api/documents/[id]/folder',
    params: documentParams,
    body: moveDocumentSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/folder/route'),
  },
  {
    name: 'document-tags-update',
    domain: 'documents',
    summary: 'Set a document’s tags and topics',
    description:
      'Replaces the tags of a document with the given list (an empty list clears them); tags must come from the fixed vocabulary. ' +
      '`topics` is optional: leave it out and the model’s topics stay as they are.',
    method: 'PATCH',
    path: '/api/documents/[id]/tags',
    params: documentParams,
    body: updateTagsSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/tags/route'),
  },
  {
    name: 'document-archive',
    domain: 'documents',
    summary: 'Archive a document',
    description:
      'Takes a document out of the working set: it leaves the default listings and stops answering questions, but the file ' +
      'and every version stay. Undo with `act: unarchive`. Needs write access on the document’s project.',
    method: 'POST',
    path: '/api/documents/[id]/archive',
    params: documentParams,
    body: archiveRequestSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/archive/route'),
  },
  {
    name: 'document-unarchive',
    domain: 'documents',
    summary: 'Bring an archived document back',
    description:
      'The reverse of `act: archive`: back in the default listings and read into the index again. Follow ' +
      '`ingest: "queued"` with document-get `view: status`.',
    method: 'POST',
    path: '/api/documents/[id]/unarchive',
    params: documentParams,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/unarchive/route'),
  },
  {
    name: 'document-status',
    domain: 'documents',
    summary: 'Read a document’s ingestion status',
    description:
      `Where the document is in reading and indexing: \`status\` is one of ${DOCUMENT_STATUSES.join(', ')}. Poll it after ` +
      'an upload; on `failed` call document-reingest, on a stuck run document-reingest `act: cancel`. `comparison` says ' +
      'where the drawing comparison of the current revision stands (`status` and `changes` as document-revision-get ' +
      '`view: changes` reads them); once it found changes, `revision.changeSummary` says what it found.',
    method: 'GET',
    path: '/api/documents/[id]/status',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/status/route'),
  },
  {
    name: 'document-text-get',
    domain: 'documents',
    summary: 'Read a text file’s contents',
    description:
      'The stored text of a plain text, Markdown or CSV document, up to a preview limit (`truncated` says when cut). Any other ' +
      'type answers 415 with where to read it instead.',
    method: 'GET',
    path: '/api/documents/[id]/text',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/text/route'),
  },
  {
    name: 'document-visual-details-get',
    domain: 'documents',
    summary: 'Read what ' + PRODUCT_NAME + ' saw on a drawing or image',
    description:
      'The visual reading of a drawing or image document: what the vision model found on its pages. ' +
      'Empty for documents that have no visual reading.',
    method: 'GET',
    path: '/api/documents/[id]/visual-details',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/visual-details/route'),
  },
  {
    name: 'document-model-get',
    domain: 'documents',
    summary: 'Read the building model of an IFC document',
    description:
      'The model record behind an IFC document (processing state and summary), or null when the document is not a model. ' +
      'Needs the ifc-models feature. For model contents use the bim operations.',
    method: 'GET',
    path: '/api/documents/[id]/model',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/model/route'),
  },
  {
    name: 'document-reingest',
    domain: 'documents',
    summary: 'Read a document again',
    description:
      'Queues the document for ingestion once more, for example after a failed read. Follow it with document-get `view: status`. ' +
      'Needs write access on the document’s project.',
    method: 'POST',
    path: '/api/documents/[id]/reingest',
    params: documentParams,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/reingest/route'),
  },
  {
    name: 'document-ingest-cancel',
    domain: 'documents',
    summary: 'Cancel a document’s running ingestion',
    description:
      'Stops a document that is still queued or being read. The document and its file stay; call document-reingest to start over. ' +
      '`result` says what the stop did (`cancelled`, `finished` if the read had ended, `unavailable`); `status` is the ' +
      'document’s status afterwards.',
    method: 'POST',
    path: '/api/documents/[id]/cancel',
    params: documentParams,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/cancel/route'),
  },
  ...workspaceSearchOperations,
  {
    name: 'document-summary-get',
    domain: 'documents',
    summary: 'Count a shelf’s documents per folder and state',
    description:
      'Counts per folder by reading state for one `shelf`, matching ' +
      'what document-list shows, plus the failed documents. Optionally filter by author kind or include archived documents.',
    method: 'GET',
    path: '/api/documents/summary',
    query: documentSummaryQuerySchema,
    shelfSelector: { in: 'query', required: true },
    load: () => import('@/app/api/documents/summary/route'),
  },
  {
    name: 'document-by-name-resolve',
    domain: 'documents',
    summary: 'Find documents by file name',
    description:
      'Resolves exact file names (case-insensitive) to listing rows on one `shelf`. ' +
      'Use it when you know the file name but not the id; names without a match are absent. Read-only.',
    method: 'POST',
    path: '/api/documents/by-name',
    body: byNameRequestSchema,
    shelfSelector: { in: 'body', required: true },
    readOnly: true,
    load: () => import('@/app/api/documents/by-name/route'),
  },
  {
    name: 'document-name-match',
    domain: 'documents',
    summary: 'Check which file names a shelf already holds',
    description:
      'Before adding files, asks which of the given names one `shelf` ' +
      'already holds, with the existing document’s id, size and content hash so identical bytes can be skipped. Read-only.',
    method: 'POST',
    path: '/api/documents/name-matches',
    body: nameProbeRequestSchema,
    shelfSelector: { in: 'body', required: true },
    readOnly: true,
    load: () => import('@/app/api/documents/name-matches/route'),
  },

  {
    name: 'document-download',
    domain: 'documents',
    summary: 'Get a time-limited download link for a document',
    description:
      'A presigned URL for the document’s current file: `{ downloadUrl, filename, contentType, fileSize }`. ' +
      '`format=pdf` links the PDF rendered from an office document or a DXF drawing (at a standard scale), to print' +
      ' or attach. The link is this person’s and expires in minutes: hand it on at once, or call again. No bytes ' +
      'here; for a PDF’s bytes use `view: file`. Records the access.',
    method: 'GET',
    path: '/api/documents/[id]/download',
    params: documentParams,
    query: documentDownloadQuerySchema,
    load: () => import('@/app/api/documents/[id]/download/route'),
  },
  {
    name: 'document-file-get',
    domain: 'documents',
    summary: 'Read the file of a document or of one of its versions',
    description:
      'The document’s current pages (a stored PDF, the PDF rendition of an office document, or a PNG, JPEG or WebP as it is), ' +
      'with `form: original` the stored file, or with `versionId` that version’s ' +
      'own bytes of any type, as an attached resource (base64 `blob`) up to 5 MiB. A larger file is not sent; ' +
      '`view: download` gives a link. A script-run script gets the stored file.',
    method: 'GET',
    path: '/api/documents/[id]/file',
    params: documentParams,
    query: documentFileQuerySchema,
    scriptDefaults: { query: { form: 'original' } },
    binaryResponse: ['application/pdf', 'application/octet-stream', 'image/*'],
    load: () => import('@/app/api/documents/[id]/file/route'),
  },
  {
    name: 'document-page-picture-get',
    domain: 'documents',
    summary: 'Read one page of a document as a picture',
    description:
      'One page of the current file (`page`, from 1), drawn as a JPEG, as an attached resource (base64 `blob`): for a caller that ' +
      'shows the page. `longSide` is its longer side in pixels. 404 for a page the file does not have or that cannot be drawn. ' +
      'Records the access.',
    method: 'GET',
    path: '/api/documents/[id]/pages/[page]/picture',
    params: pagePictureParamsSchema,
    query: pagePictureQuerySchema,
    binaryResponse: ['image/jpeg'],
    load: () => import('@/app/api/documents/[id]/pages/[page]/picture/route'),
  },
  {
    name: 'run-file-rendition-get',
    domain: 'documents',
    summary: 'Read a file a script-run returned as pages, to look at it',
    description:
      'The pages of a file a script-run returned under `stagedFileId` (a PDF, PNG or JPEG as it is, a Word, Excel or ' +
      'PowerPoint file as its PDF rendition), as an attached resource (base64 `blob`) up to 5 MiB, while its link lives ' +
      '(an hour). Only the person the run ran for reads it. document-look takes the same `run_file` to look at it.',
    method: 'GET',
    path: '/api/documents/run-files/[id]/rendition',
    params: z.object({ id: z.string().uuid().describe('The stagedFileId script-run answered for the file.') }),
    binaryResponse: ['application/pdf', 'image/*'],
    load: () => import('@/app/api/documents/run-files/[id]/rendition/route'),
  },
  {
    name: 'document-preview-get',
    domain: 'documents',
    summary: 'Get a time-limited preview link for a document',
    description:
      'Presigns an inline preview of the document: `{ url, contentType, filename, imageUrl, rendition }`. An office document is ' +
      'previewed through its PDF rendition. The URL expires (an hour at most); call again for a fresh one. 415 for content that ' +
      'cannot be previewed, 502 `RENDITION_FAILED` when the conversion failed. No bytes are sent here.',
    method: 'GET',
    path: '/api/documents/[id]/preview',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/preview/route'),
  },
  {
    name: 'document-thumbnail-get',
    domain: 'documents',
    summary: 'Get a document’s thumbnail link',
    description:
      'A time-limited URL of the document’s thumbnail image, `{ url }`: its first page, or for an IFC model its building. ' +
      '`url: null` when it has none (the file is held by the upload screening, or cannot be drawn), with `pending: true` while ' +
      'it is still being drawn. A page has no image: `opening` holds its first blocks. The link expires; no bytes are sent here.',
    method: 'GET',
    path: '/api/documents/[id]/thumbnail',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/thumbnail/route'),
  },
  {
    name: 'document-upload',
    domain: 'documents',
    summary: 'Upload a file to a project, the office shelf or the caller’s own shelf',
    description:
      `Stores one file on a shelf, optionally in a folder, and ingests it. ${SIZE_NOTE} Send \`body.files[0]\` as ` +
      '{ name, mimeType, contentBase64 } and the `shelf`. A file sent through an ' +
      'upload link instead names its bytes with `body.fields.stagedFileId` and `name`, no `files`; the link is used up once ' +
      'it is filed. Follow it with document-get `view: status`.',
    method: 'POST',
    path: '/api/documents/upload',
    body: uploadBody,
    bodyEncoding: 'multipart',
    shelfSelector: { in: 'fields', required: true },
    links: 'document',
    examples: [projectUploadExample, stagedUploadExample],
    load: () => import('@/app/api/documents/upload/route'),
  },
  {
    name: 'document-upload-link',
    domain: 'documents',
    summary: 'Get a short-lived URL to PUT a file from your own disk, for a file too large to send as base64',
    description:
      'For a file on the caller’s own disk, of any size up to the office’s document limit: answers `put` (method, `url`, ' +
      '`headers`), a `curl` line doing the same, `stagedFileId`, `expiresAt` (fifteen minutes) and `then`, the call that ' +
      'files it. PUT exactly `size` bytes to the URL once; the URL is a credential, so hand it to no one. Then call ' +
      'document-upload with `then.input` plus the `shelf`. Type, size and quota are checked ' +
      'here and again on filing, with the screening, folder and write rights of any upload. Stores nothing until the PUT.',
    method: 'POST',
    path: '/api/documents/upload-links',
    body: uploadLinkRequestSchema,
    examples: [{ body: { name: 'Grundriss EG.pdf', size: 48_234_112, mimeType: 'application/pdf' } }],
    load: () => import('@/app/api/documents/upload-links/route'),
  },
  {
    name: 'document-link-import',
    domain: 'documents',
    summary: 'Fetch files from public links into a project',
    description:
      'Fetches up to 20 files from public https addresses and files them in the project, a ZIP as the files it holds. Give the ' +
      'address of each file itself, as the page that links it gives it. Answers `filed` (url, documentId, filename) and ' +
      '`failed` with the reason: a file behind a sign-in has to be downloaded by a person. Follow the reading with ' +
      'document-get `view: status`.',
    method: 'POST',
    path: '/api/projects/[id]/documents/from-links',
    params: z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') }),
    body: linkImportRequestSchema,
    links: 'document',
    examples: [
      {
        params: { id: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11' },
        body: { links: [{ url: 'https://tenders.example.com/42/brief.pdf', name: 'Brief.pdf' }] },
      },
    ],
    load: () => import('@/app/api/projects/[id]/documents/from-links/route'),
  },
  {
    name: 'session-document-upload',
    domain: 'documents',
    summary: 'Attach a file to a conversation',
    description:
      `Stores one file privately on one conversation, outside every project shelf, and ingests it there. ${SIZE_NOTE} ` +
      'Send `body.files[0]` as { name, mimeType, contentBase64 } and `body.fields.conversationId` (created if missing). ' +
      'Returns `{ documentId, status, filename, collectionName }`; follow the reading with document-get `view: status`.',
    method: 'POST',
    path: '/api/session/documents/upload',
    body: sessionUploadBody,
    bodyEncoding: 'multipart',
    load: () => import('@/app/api/session/documents/upload/route'),
  },

] as const satisfies readonly AgentOperation[]
