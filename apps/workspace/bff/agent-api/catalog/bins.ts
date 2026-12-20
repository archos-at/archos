import { z } from 'zod'
import { startBinEntryRunSchema } from '@/lib/projects/bin-entry-runs/types'
import { binListQuerySchema } from '@/lib/projects/folder-bin-wire'
import type { AgentOperation } from '../operation'
import { fileRunParams } from './file-run-params'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const folderParams = projectParams.extend({
  folderId: z.string().describe('The folder id, from folder-list.'),
})
const officeBinParams = z.object({
  folderId: z.string().describe('The folder id, from folder-list.'),
})

export const binOperations = [
  {
    name: 'project-folder-bin-list',
    domain: 'folders',
    summary: 'List a project’s bin: deleted folders and documents',
    description:
      "The project's bin, newest first, paged (`nextCursor`): deleted folders, who deleted each, when it is purged. An entry " +
      'with `document` is one document: restore it with document-update `act: restore`; a folder with folder-change `act: restore`.',
    method: 'GET',
    path: '/api/projects/[id]/bin',
    params: projectParams,
    query: binListQuerySchema,
    load: () => import('@/app/api/projects/[id]/bin/route'),
  },
  {
    name: 'project-folder-restore',
    domain: 'folders',
    summary: 'Restore a folder from the bin',
    description:
      'Brings a deleted folder back with its access, subfolders and documents. The response says ' +
      "`restoredTo: 'root'` when its former parent no longer exists. Folder ids come from " +
      'folder-list `view: bin`.',
    method: 'POST',
    path: '/api/projects/[id]/bin/[folderId]/restore',
    params: folderParams,
    load: () => import('@/app/api/projects/[id]/bin/[folderId]/restore/route'),
  },
  {
    name: 'project-folder-bin-purge',
    domain: 'folders',
    summary: 'Permanently delete a folder from the bin now',
    description:
      'Permanently deletes a binned folder, with its subfolders and documents, instead of waiting for the ' +
      'grace period. This cannot be undone. Needs project:manage; a legal hold refuses it with 409 ' +
      'without naming the hold. Folder ids come from folder-list `view: bin`.',
    method: 'DELETE',
    path: '/api/projects/[id]/bin/[folderId]',
    params: folderParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/bin/[folderId]/route'),
  },
  {
    name: 'office-shelf-folder-bin-list',
    domain: 'folders',
    summary: 'List the office shelf’s bin: deleted folders and documents',
    description:
      "The office shelf's bin, newest first, paged (`nextCursor`): deleted folders, who deleted each, when it is purged. " +
      'An entry with `document` is one document: restore it with document-update `act: restore`; a folder with ' +
      'folder-change `act: restore`. Any member may read.',
    method: 'GET',
    path: '/api/office-shelf/bin',
    query: binListQuerySchema,
    load: () => import('@/app/api/office-shelf/bin/route'),
  },
  {
    name: 'office-shelf-folder-restore',
    domain: 'folders',
    summary: 'Restore an office shelf folder from the bin',
    description:
      'Brings a deleted office shelf folder back with its subfolders and documents, which are read again. The response ' +
      "says `restoredTo: 'root'` when its former parent no longer exists. Folder ids come from " +
      'folder-list `view: bin`. Needs org:office_shelf:manage.',
    method: 'POST',
    path: '/api/office-shelf/bin/[folderId]/restore',
    params: officeBinParams,
    load: () => import('@/app/api/office-shelf/bin/[folderId]/restore/route'),
  },
  {
    name: 'office-shelf-folder-bin-purge',
    domain: 'folders',
    summary: 'Permanently delete an office shelf folder from the bin now',
    description:
      'Permanently deletes a binned office shelf folder, with its subfolders and documents, instead of waiting for the ' +
      'grace period. This cannot be undone. Needs org:office_shelf:manage; a legal hold refuses it with 409 without ' +
      'naming the hold. Folder ids come from folder-list `view: bin`.',
    method: 'DELETE',
    path: '/api/office-shelf/bin/[folderId]',
    params: officeBinParams,
    destructive: true,
    load: () => import('@/app/api/office-shelf/bin/[folderId]/route'),
  },
  {
    name: 'bin-entry-run-start',
    domain: 'folders',
    summary: 'Restore several bin entries, or empty a bin, at once',
    description:
      'Starts a run over the bin of one `shelf`, ' +
      'one entry at a time. `kind: restore` brings back the entries in `folderIds` (ids from the bin listing); ' +
      '`kind: purge` empties the bin of every entry the caller may delete for good, which cannot be undone. Answers' +
      ' at once in `running`; follow with file-run-get `kind: bin-entries`. Entries under a legal hold or out of the caller’s ' +
      'reach are listed in `refused` with the reason.',
    method: 'POST',
    path: '/api/documents/bin-entry-runs',
    body: startBinEntryRunSchema,
    shelfSelector: { in: 'body', required: true, scopeRequired: true },
    destructive: true,
    flatNames: { 'body.kind': 'action' },
    load: () => import('@/app/api/documents/bin-entry-runs/route'),
  },
  {
    name: 'bin-entry-run-get',
    domain: 'folders',
    summary: 'Read one restore-many or empty-bin run',
    description:
      'The run’s `kind` (restore, purge), `status` (running, done, failed), `done` of `total`, the entries `completed` and those ' +
      '`refused` with a reason (forbidden, legal_hold, name_taken, gone, failed). Only its starter reads it.',
    method: 'GET',
    path: '/api/documents/bin-entry-runs/[runId]',
    params: fileRunParams('bin-entries'),
    spansProjects: 'always',
    load: () => import('@/app/api/documents/bin-entry-runs/[runId]/route'),
  },
] as const satisfies readonly AgentOperation[]
