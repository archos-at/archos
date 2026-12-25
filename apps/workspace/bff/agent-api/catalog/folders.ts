import { z } from 'zod'
import { issueListQuerySchema } from '@/lib/annotations/project-types'
import { createHoldSchema } from '@/lib/compliance/hold-wire'
import { declareDocumentRoleSchema } from '@/lib/document-roles/role-wire'
import {
  createFolderSchema,
  ensureFoldersSchema,
  folderListQuerySchema,
  shelfFolderListQuerySchema,
  updateFolderSchema,
} from '@/lib/documents/folder-wire'
import { documentFindingsQuerySchema } from '@/lib/documents/findings-wire'
import { sheetListQuerySchema } from '@/lib/sheets/sheet-wire'
import { documentListQuerySchema } from '@/lib/documents/list-query'
import { applyRootSortRequestSchema } from '@/lib/filing/root-sort-wire'
import {
  decideFolderNormsBodySchema,
  folderNormsParamsSchema,
  listFolderNormsQuerySchema,
} from '@/lib/office-shelf/folder-norms-wire'
import { folderAccessSchema } from '@/lib/projects/folder-access-wire'
import {
  openUploadBatchSchema,
  sealUploadBatchSchema,
  uploadHistoryQuerySchema,
} from '@/lib/upload-batches/batch-wire'
import type { AgentOperation } from '../operation'
import { PRODUCT_NAME } from '@/lib/brand'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const folderParams = projectParams.extend({
  folderId: z.string().describe('The folder id, from folder-list.'),
})
const officeFolderParams = z.object({
  folderId: z.string().describe('The folder id, from folder-list.'),
})
const bindingParams = projectParams.extend({
  bindingId: z.string().describe('The role binding id, from project-get `view: document-roles`.'),
})
const batchParams = z.object({
  id: z.string().describe('The upload batch id, the uuid given to document-upload-batch `act: open`.'),
})
const rootSortRunParams = z.object({
  runId: z.string().describe('The run’s `id`, as file-run-start `kind: root-sort` answered it, or the `run` of file-run-get `kind: shelf-root`.'),
})
const holdParams = z.object({ id: z.string().describe('The legal hold id, from organization-get `view: holds`.') })

export const foldersOperations = [
  {
    name: 'project-folder-list',
    domain: 'folders',
    summary: 'List a project’s folders',
    description:
      "The project's folder tree in one call: every folder the person may read, with its id, name, parent, path and " +
      "the person's own access, plus `rootAccess`. `counts: true` (project folders only) adds each folder's `documentCount` and `rootDocumentCount`. " +
      'Folder ids feed folder-change and `folderId` of document-list.',
    method: 'GET',
    path: '/api/projects/[id]/folders',
    params: projectParams,
    query: folderListQuerySchema,
    load: () => import('@/app/api/projects/[id]/folders/route'),
  },
  {
    name: 'project-folder-create',
    domain: 'folders',
    summary: 'Create a folder in a project',
    description:
      'Creates one folder under `parentId` (null or absent: the project root). Refused with a message ' +
      'when a sibling already has the name; to get-or-create whole paths use `act: ensure`. ' +
      'Returns `{ folder }`. Needs write access on the parent folder.',
    method: 'POST',
    path: '/api/projects/[id]/folders',
    params: projectParams,
    body: createFolderSchema,
    load: () => import('@/app/api/projects/[id]/folders/route'),
  },
  {
    name: 'project-folder-ensure',
    domain: 'folders',
    summary: 'Resolve folder paths, creating the missing',
    description:
      'Takes directory paths (relative to `parentId`, null: the root) and returns the folders plus `folderIdByPath`, ' +
      'creating what is missing; an existing folder is success. Safe to repeat.',
    method: 'POST',
    path: '/api/projects/[id]/folders/ensure',
    params: projectParams,
    body: ensureFoldersSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/folders/ensure/route'),
  },
  {
    name: 'project-folder-update',
    domain: 'folders',
    summary: 'Rename, move or describe a project folder',
    description:
      "Changes a folder's `name`, `parentId` (null: the project root) or `description` (null clears it); send only what " +
      'changes. A move that changes who can open the subtree needs project:manage and the person’s own yes.',
    method: 'PATCH',
    path: '/api/projects/[id]/folders/[folderId]',
    params: folderParams,
    body: updateFolderSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/folders/[folderId]/route'),
  },
  {
    name: 'project-folder-delete',
    domain: 'folders',
    summary: 'Move a project folder to the bin',
    description:
      "Moves the folder with its subfolders and documents to the project's bin. It stays " +
      'restorable (`act: restore`) until the `purgeAfter` date the response names, then is ' +
      'purged. Returns `{ documentsBinned, foldersBinned, purgeAfter }`. Needs write access on the ' +
      'folder and everything below it.',
    method: 'DELETE',
    path: '/api/projects/[id]/folders/[folderId]',
    params: folderParams,
    load: () => import('@/app/api/projects/[id]/folders/[folderId]/route'),
  },
  {
    name: 'office-shelf-folder-list',
    domain: 'folders',
    summary: 'List the office shelf folders',
    description:
      'Every folder of the office shelf, in the same shape as ' +
      'a project’s. Any member may read. Folder ids feed folder-change and the `folderId` filter of document-list.',
    method: 'GET',
    path: '/api/office-shelf/folders',
    query: shelfFolderListQuerySchema,
    load: () => import('@/app/api/office-shelf/folders/route'),
  },
  {
    name: 'office-shelf-folder-create',
    domain: 'folders',
    summary: 'Create an office shelf folder',
    description:
      'Creates one folder under `parentId` (null or absent: the shelf root). Needs ' +
      'org:office_shelf:manage. Refused when a sibling has the name; use `act: ensure` to ' +
      'get-or-create paths. Returns `{ folder }`.',
    method: 'POST',
    path: '/api/office-shelf/folders',
    body: createFolderSchema,
    load: () => import('@/app/api/office-shelf/folders/route'),
  },
  {
    name: 'office-shelf-folder-ensure',
    domain: 'folders',
    summary: 'Resolve office shelf folder paths, creating the missing',
    description:
      'Takes directory paths (relative to `parentId`, null: the shelf root), returns the folders plus ' +
      '`folderIdByPath`, and creates whatever is missing. An existing folder counts as success. Needs ' +
      'org:office_shelf:manage. Safe to repeat.',
    method: 'POST',
    path: '/api/office-shelf/folders/ensure',
    body: ensureFoldersSchema,
    idempotent: true,
    load: () => import('@/app/api/office-shelf/folders/ensure/route'),
  },
  {
    name: 'office-shelf-folder-update',
    domain: 'folders',
    summary: 'Rename, move or describe an office shelf folder',
    description:
      "Changes a folder's `name`, `parentId` (null: the shelf root) or `description` (null clears it); send only what " +
      'changes. Needs org:office_shelf:manage.',
    method: 'PATCH',
    path: '/api/office-shelf/folders/[folderId]',
    params: officeFolderParams,
    body: updateFolderSchema,
    idempotent: true,
    load: () => import('@/app/api/office-shelf/folders/[folderId]/route'),
  },
  {
    name: 'office-shelf-folder-delete',
    domain: 'folders',
    summary: 'Move an office shelf folder to the bin',
    description:
      "Moves the folder with its subfolders and documents to the office shelf's bin, restorable " +
      '(`act: restore`) until the `purgeAfter` the response names: `{ documentsBinned, foldersBinned, ' +
      'purgeAfter }`. A topic of the base knowledge (under its root) is deleted as before: its norms and subtopics move ' +
      'up, `{ documentsMoved, foldersMoved }`. A legal hold or a norm in the folder refuses it (409). Folder ids come ' +
      'from folder-list. Needs org:office_shelf:manage.',
    method: 'DELETE',
    path: '/api/office-shelf/folders/[folderId]',
    params: officeFolderParams,
    load: () => import('@/app/api/office-shelf/folders/[folderId]/route'),
  },
  {
    name: 'office-shelf-folder-norms-list',
    domain: 'folders',
    summary: 'List the files in an office shelf folder that read as norms',
    description:
      'Files in the folder whose name reads as a norm and that are neither base knowledge nor kept as ordinary ' +
      'files. A person decides whether they move. Needs org:office_shelf:manage.',
    method: 'GET',
    path: '/api/office-shelf/folders/[folderId]/norms',
    params: folderNormsParamsSchema,
    query: listFolderNormsQuerySchema,
    load: () => import('@/app/api/office-shelf/folders/[folderId]/norms/route'),
  },
  {
    name: 'office-shelf-folder-norms-decide',
    domain: 'folders',
    summary: 'Move a folder’s norms to base knowledge, or keep them as ordinary files',
    description:
      'Acts on the files base-knowledge-get `view: folder-norms` lists, up to 50 a call (`remaining` counts the rest). The folder ' +
      'stays. Needs org:office_shelf:manage.',
    method: 'POST',
    personDecides: true,
    path: '/api/office-shelf/folders/[folderId]/norms',
    params: folderNormsParamsSchema,
    body: decideFolderNormsBodySchema,
    load: () => import('@/app/api/office-shelf/folders/[folderId]/norms/route'),
  },
  {
    name: 'document-list',
    domain: 'documents',
    links: 'document',
    summary: 'List the documents of a project or the office shelf',
    description:
      'One page of a shelf’s documents with name, folder, author, lifecycle and version state, of one `shelf`. 100 a page by default, `limit` up to 500; `folderId` (a ' +
      'folder id or `root`) reads one folder level, else the whole shelf. Filter with `q`, `state`, `authoredBy`; order with ' +
      '`sort` and `dir`. Follow `nextCursor` (pass it as `cursor`) until it is null.',
    method: 'GET',
    path: '/api/documents',
    query: documentListQuerySchema,
    shelfSelector: { in: 'query', required: true },
    load: () => import('@/app/api/documents/route'),
  },
  {
    name: 'document-role-list',
    domain: 'documents',
    summary: 'List a project’s document roles',
    description:
      'The role bindings of the project (which document is the Baugenehmigung, the Lageplan and so on) ' +
      'in `roles`, plus `missing`: the roles ' + PRODUCT_NAME + ' expects the project to hold and does not. Binding ' +
      'ids feed document-update `act: role-clear`.',
    method: 'GET',
    path: '/api/projects/[id]/document-roles',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/document-roles/route'),
  },
  {
    name: 'project-document-findings',
    domain: 'documents',
    summary: 'List what a project’s documents say about each other',
    description:
      "Findings read from the project's documents at ingest: `profile_contradiction` (a current document states a " +
      'fact, e.g. building_class, that differs from the confirmed project profile; `profileValue` is the profile side), ' +
      '`contradiction` (two current documents state one fact, ' +
      'e.g. storeys_above_ground, with different values), `missing_document` (a document points at a document type ' +
      'the project does not hold), `missing_plan` (a drawing number no document matches) and `incomplete_read` ' +
      '(pages ' + PRODUCT_NAME + ' could not fully read). Each finding names its documents and pages in `sources`; open them with ' +
      'document-get. Pass `documentId` to also get that document’s references resolved to project documents and ' +
      'the documents that point at it.',
    method: 'GET',
    path: '/api/projects/[id]/document-findings',
    params: projectParams,
    query: documentFindingsQuerySchema,
    load: () => import('@/app/api/projects/[id]/document-findings/route'),
  },
  {
    name: 'project-sheet-list',
    domain: 'documents',
    summary: "List a project's sheet index",
    description:
      'One row per page of the project PDFs: kind and view (decided); drawingNumber, revisionIndex, scale and ' +
      'storey (a code: ground, upper_2) read from the title block, else null; sources per value; laterIndex ' +
      'when a document prints the number at a higher index. Page with nextCursor; open rows with document-get.',
    method: 'GET',
    path: '/api/projects/[id]/sheets',
    params: projectParams,
    query: sheetListQuerySchema,
    load: () => import('@/app/api/projects/[id]/sheets/route'),
  },
  {
    name: 'document-role-declare',
    domain: 'documents',
    summary: 'Declare a document’s role in a project',
    description:
      "Binds `documentId` to a `role` of the project's vocabulary (optionally for one " +
      "`scopeInstanceId`). Your call counts as a person's confirmation. Returns the binding. Document " +
      'ids come from document-list.',
    method: 'POST',
    path: '/api/projects/[id]/document-roles',
    params: projectParams,
    body: declareDocumentRoleSchema,
    load: () => import('@/app/api/projects/[id]/document-roles/route'),
  },
  {
    name: 'document-role-clear',
    domain: 'documents',
    summary: 'Clear a document-role binding',
    description:
      'Removes one role binding; the document itself stays. Binding ids come from project-get `view: document-roles`. ' +
      'Declare the role again with `act: role`.',
    method: 'DELETE',
    path: '/api/projects/[id]/document-roles/[bindingId]',
    params: bindingParams,
    load: () => import('@/app/api/projects/[id]/document-roles/[bindingId]/route'),
  },
  {
    name: 'project-upload-list',
    domain: 'documents',
    summary: 'List a project’s uploads, newest first: which files, where to, by whom',
    description:
      'Who brought which files into the project when, and how each upload ended, newest first. Each upload names its first ' +
      '`files` with their document id and place; `moreFiles` counts the rest, which document-list `since` lists. `since` (a day, or days back ' +
      'such as -7d) keeps what came from that day on. Follow `nextCursor` (pass it as `cursor`) until it is null. What the ' +
      'screening kept back is in document-list `view: upload-batch`, which only the uploader may read.',
    method: 'GET',
    path: '/api/projects/[id]/uploads',
    params: projectParams,
    query: uploadHistoryQuerySchema,
    load: () => import('@/app/api/projects/[id]/uploads/route'),
  },
  {
    name: 'upload-arriving-get',
    domain: 'documents',
    summary: 'Read which of the person’s uploads are still being read',
    description:
      'The person’s own uploads of the last two days that are not finished: `arriving`, each with how many files are `expected`, ' +
      '`read`, `failed` and `held`, and whether files are still being sent. A finished one is an `upload.completed` item in the inbox.',
    method: 'GET',
    path: '/api/upload-batches',
    spansProjects: 'always',
    load: () => import('@/app/api/upload-batches/route'),
  },
  {
    name: 'upload-batch-open',
    domain: 'documents',
    summary: 'Open an upload batch',
    description:
      'Announces an upload before its first file: pass a fresh uuid `id`, the `scope` (project, ' +
      'office_shelf or session), `projectId` for a project upload, and `expectedCount`. The server then ' +
      'knows when all files are read and keeps the upload history. Seal it with `act: seal` after ' +
      'the last file.',
    method: 'POST',
    path: '/api/upload-batches',
    body: openUploadBatchSchema,
    load: () => import('@/app/api/upload-batches/route'),
  },
  {
    name: 'upload-batch-seal',
    domain: 'documents',
    summary: 'Seal an upload batch',
    description:
      'Closes an upload batch after the last file: `unchanged` and `failed` count the files that wrote ' +
      'no row, `excluded` the names the screening refused as terms and counts. Only the uploader may ' +
      'seal. The id is the one given to `act: open`.',
    method: 'POST',
    path: '/api/upload-batches/[id]/seal',
    params: batchParams,
    body: sealUploadBatchSchema,
    load: () => import('@/app/api/upload-batches/[id]/seal/route'),
  },
  {
    name: 'upload-batch-get',
    domain: 'documents',
    summary: 'Read one upload’s summary',
    description:
      'What arrived in one upload, where it was filed, what each file is and what was held back and ' +
      'why. Only the uploader may read it; anyone else is answered as if it did not exist.',
    method: 'GET',
    path: '/api/upload-batches/[id]',
    params: batchParams,
    load: () => import('@/app/api/upload-batches/[id]/route'),
  },
  {
    name: 'quarantine-list',
    domain: 'documents',
    summary: 'List the quarantine queue',
    description:
      'Documents the content check held back that the person may allow or delete: org admins see the ' +
      "organization's queue, project admins their projects' part, everyone else an empty `items` list. " +
      '`more` says that held files are left which the list does not show.',
    method: 'GET',
    path: '/api/quarantine',
    spansProjects: 'always',
    load: () => import('@/app/api/quarantine/route'),
  },
  {
    name: 'hold-list',
    domain: 'documents',
    summary: 'List open legal holds',
    description:
      'The open legal holds of the organization, each with its entity, reason and id. Needs the ' +
      'compliance permission.',
    method: 'GET',
    path: '/api/holds',
    spansProjects: 'always',
    load: () => import('@/app/api/holds/route'),
  },
  {
    name: 'hold-create',
    domain: 'documents',
    summary: 'Place a legal hold',
    description:
      'Preserves an entity (`entityType` project, document, conversation, organization, user or folder, ' +
      'and its `entityId`) and blocks its purge, with a `reason`. An id the organization does not have is refused ' +
      '(400), as it would hold nothing. Needs the compliance permission. ' +
      'Returns the hold. Lifting it is a separate, sensitive decision.',
    method: 'POST',
    path: '/api/holds',
    body: createHoldSchema,
    load: () => import('@/app/api/holds/route'),
  },
  {
    name: 'hold-release',
    domain: 'documents',
    summary: 'Release a legal hold',
    description:
      'Lifts a legal hold so the held data can be purged again on its normal schedule. Needs the ' +
      'compliance permission. Hold ids come from organization-get `view: holds`.',
    method: 'POST',
    path: '/api/holds/[id]/release',
    params: holdParams,
    destructive: true,
    sensitivity: 'control',
    load: () => import('@/app/api/holds/[id]/release/route'),
  },
  {
    name: 'deletion-list',
    tier: 'code',
    domain: 'documents',
    summary: 'List pending and failed deletions',
    description:
      "The organization's pending and failed deletions behind the Recently deleted view; failed rows " +
      'are purges that got stuck. Needs the compliance permission.',
    method: 'GET',
    path: '/api/deletions',
    spansProjects: 'always',
    load: () => import('@/app/api/deletions/route'),
  },
  {
    name: 'project-annotation-list',
    domain: 'review',
    summary: 'List the issues of one project or of every project, such as what is open for me',
    description:
      'Issues (open points, defects, annotations) on every document the person may see, each with its project, a page at a time. ' +
      'Without `projectId` it covers every project the person may open and the office’s shared documents: what is open for the person is ' +
      '`assignee: me`. Narrow with `status`, `due`, `since` and `anchor` (view: only the marks on building models); follow `nextCursor` (pass it as `cursor`). The first page also carries ' +
      '`issues`, those handed over from an answer, on no document, and the `total`. It lists issues only: with `assignee: me`, ' +
      '`alsoWaiting` counts the reviews, task runs and other requests that wait for the person: read them with inbox-get `filter: requests`.',
    method: 'GET',
    path: '/api/issues',
    query: issueListQuerySchema,
    spansProjects: 'unlessScoped',
    load: () => import('@/app/api/issues/route'),
  },
  {
    name: 'project-folder-access-get',
    domain: 'folders',
    summary: 'Read who may open a project folder',
    description:
      'The folder’s access as it is now: `{ mode: "inherit" }`, or `{ mode: "custom", everyoneReads, people: [{ userId, level }] }`. ' +
      'Needs manage rights on the project and write access on the folder, as a change would. Change it with access-change `act: folder-access`. ' +
      'Folder ids come from folder-list.',
    method: 'GET',
    path: '/api/projects/[id]/folders/[folderId]/access',
    params: folderParams,
    load: () => import('@/app/api/projects/[id]/folders/[folderId]/access/route'),
  },
  {
    name: 'project-folder-access-set',
    domain: 'folders',
    summary: 'Set who may open a project folder',
    description:
      'Replaces the folder’s access: `{ mode: "inherit" }`, or `{ mode: "custom", everyoneReads, people: [{ userId, level }] }` ' +
      '(`read` or `write`, at most 50 people, ids from people-list `of: organization`). `failed` lists documents that did not move; ' +
      'call again to retry. Read it first with people-list `of: folder-access`. Sensitive: the person confirms every call.',
    method: 'PUT',
    path: '/api/projects/[id]/folders/[folderId]/access',
    params: folderParams,
    body: folderAccessSchema,
    sensitivity: 'access',
    load: () => import('@/app/api/projects/[id]/folders/[folderId]/access/route'),
  },
  {
    name: 'project-root-sort-get',
    domain: 'folders',
    summary: 'Read what a project root holds, and the latest sort',
    description:
      "How many files and folders the project's root holds, how many files ingestion has not read yet " +
      '(`unreadable`, they are left where they are), and the person’s latest root-sort run (`run`, null ' +
      'when there is none). Call it before file-run-start `kind: root-sort`, and to find a run to follow with ' +
      'file-run-get `kind: root-sort`.',
    method: 'GET',
    path: '/api/projects/[id]/root-sort',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/root-sort/route'),
  },
  {
    name: 'project-root-sort-start',
    domain: 'folders',
    summary: 'Sort a project root’s loose files into its folders',
    description:
      "Starts a server run that proposes a folder for every loose file in the project's root (existing folders, or new ones). " +
      'Nothing moves yet. Follow the run with file-run-get `kind: root-sort` until `ready`, then send what to keep with ' +
      'file-run-change `act: apply-root-sort`. ' +
      'Refused when there is no folder, no loose file, or a sort already running.',
    method: 'POST',
    path: '/api/projects/[id]/root-sort',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/root-sort/route'),
  },
  {
    name: 'office-shelf-root-sort-get',
    domain: 'folders',
    summary: 'Read what the office shelf root holds, and the latest sort',
    description:
      'How many files and folders the office shelf root holds, how many files ingestion has not read yet, ' +
      'and the person’s latest root-sort run there (`run`, null when there is none). Needs ' +
      'org:office_shelf:manage. Call it before file-run-start `kind: root-sort`.',
    method: 'GET',
    path: '/api/office-shelf/root-sort',
    load: () => import('@/app/api/office-shelf/root-sort/route'),
  },
  {
    name: 'office-shelf-root-sort-start',
    domain: 'folders',
    summary: 'Sort the office shelf root’s loose files into its folders',
    description:
      'Starts a server run that proposes a folder for every loose file in the office shelf root, as ' +
      'on a project. Nothing moves yet. Returns the run; follow it with file-run-get `kind: root-sort` ' +
      'and apply what the person keeps with file-run-change `act: apply-root-sort`. Needs ' +
      'org:office_shelf:manage.',
    method: 'POST',
    path: '/api/office-shelf/root-sort',
    load: () => import('@/app/api/office-shelf/root-sort/route'),
  },
  {
    name: 'root-sort-run-get',
    domain: 'folders',
    summary: 'Read one root-sort run',
    description:
      'The run’s `status` (judging, grouping, ready, applying, applied, undoing, undone, cancelled, failed) and `progress`. ' +
      'Once `ready`, `review` holds one placement per file (`folderId` or `newFolderPath`, with `reason` and `confidence`). ' +
      'Only its starter reads it. Next: file-run-change `act: apply-root-sort` or `act: cancel-root-sort`.',
    method: 'GET',
    path: '/api/root-sort-runs/[runId]',
    params: rootSortRunParams,
    spansProjects: 'always',
    load: () => import('@/app/api/root-sort-runs/[runId]/route'),
  },
  {
    name: 'root-sort-run-apply',
    domain: 'folders',
    summary: 'Apply the placements kept from a ready root-sort run',
    description:
      'Takes the placements to keep, each `{ documentId, folderId, newFolderPath }` from the run’s ' +
      'review (both null keeps a file in the root), and moves the files on the server: kept new folders ' +
      'are created first. Only a `ready` run applies. Answers at once with the run in `applying`; follow ' +
      'it with file-run-get `kind: root-sort`. file-run-change `act: undo-root-sort` sends the moved files back.',
    method: 'POST',
    path: '/api/root-sort-runs/[runId]/apply',
    params: rootSortRunParams,
    body: applyRootSortRequestSchema,
    examples: [
      {
        params: { runId: '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b' },
        body: {
          keep: [
            {
              documentId: '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d',
              folderId: '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7',
              newFolderPath: null,
            },
            { documentId: '1c0b9a8d-7e6f-4b5a-9c3d-2e1f0a9b8c7d', folderId: null, newFolderPath: 'Statik/Berechnungen' },
          ],
        },
      },
    ],
    load: () => import('@/app/api/root-sort-runs/[runId]/apply/route'),
  },
  {
    name: 'root-sort-run-cancel',
    domain: 'folders',
    summary: 'Stop a root-sort run before anything moved',
    description:
      'Cancels a run that is judging, grouping or waiting for review; nothing was moved, so nothing ' +
      'changes on the shelf. A run already applying finishes what it started; undo it afterwards with ' +
      'file-run-change `act: undo-root-sort`. Returns the run.',
    method: 'POST',
    path: '/api/root-sort-runs/[runId]/cancel',
    params: rootSortRunParams,
    idempotent: true,
    load: () => import('@/app/api/root-sort-runs/[runId]/cancel/route'),
  },
  {
    name: 'root-sort-run-undo',
    domain: 'folders',
    summary: 'Send what a root-sort run moved back to the root',
    description:
      'Moves every file an applied (or partly applied, then failed) run moved back to the shelf root; ' +
      'folders it created stay. Answers at once with the run in `undoing`; follow it with ' +
      'file-run-get `kind: root-sort`. Refused when the run moved nothing.',
    method: 'POST',
    path: '/api/root-sort-runs/[runId]/undo',
    params: rootSortRunParams,
    load: () => import('@/app/api/root-sort-runs/[runId]/undo/route'),
  },
] as const satisfies readonly AgentOperation[]
