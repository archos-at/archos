import { z } from 'zod'
import { createFolderSchema, ensureFoldersSchema, shelfFolderListQuerySchema, updateFolderSchema } from '@/lib/documents/folder-wire'
import { binListQuerySchema } from '@/lib/projects/folder-bin-wire'
import type { AgentOperation } from '../operation'

const folderParams = z.object({
  folderId: z.string().describe('The folder id, from folder-list.'),
})

export const personalShelfOperations = [
  {
    name: 'personal-shelf-folder-list',
    domain: 'folders',
    summary: 'List the folders of the caller’s own shelf',
    description:
      'Every folder of the caller’s own shelf, in the same shape as a project’s. Only its owner reaches it: ' +
      'it names no one else’s shelf. Folder ids feed folder-change and the `folderId` filter of document-list with ' +
      '`scope: personal`.',
    method: 'GET',
    path: '/api/personal-shelf/folders',
    query: shelfFolderListQuerySchema,
    load: () => import('@/app/api/personal-shelf/folders/route'),
  },
  {
    name: 'personal-shelf-folder-create',
    domain: 'folders',
    summary: 'Create a folder on the caller’s own shelf',
    description:
      'Creates one folder under `parentId` (null or absent: the shelf root) on the caller’s own shelf. Refused when a sibling ' +
      'has the name; use `act: ensure` to get-or-create paths. Returns `{ folder }`. Only the shelf’s owner may.',
    method: 'POST',
    path: '/api/personal-shelf/folders',
    body: createFolderSchema,
    standsAlone: async () => (await import('@/lib/autonomy/plain')).ownFolderStandsAlone,
    load: () => import('@/app/api/personal-shelf/folders/route'),
  },
  {
    name: 'personal-shelf-folder-ensure',
    domain: 'folders',
    summary: 'Resolve folder paths on the caller’s own shelf, creating the missing',
    description:
      'Takes directory paths (relative to `parentId`, null: the shelf root) on the caller’s own shelf, returns the folders ' +
      'plus `folderIdByPath`, and creates whatever is missing. An existing folder counts as success. Safe to repeat.',
    method: 'POST',
    path: '/api/personal-shelf/folders/ensure',
    body: ensureFoldersSchema,
    idempotent: true,
    load: () => import('@/app/api/personal-shelf/folders/ensure/route'),
  },
  {
    name: 'personal-shelf-folder-update',
    domain: 'folders',
    summary: 'Rename, move or describe a folder on the caller’s own shelf',
    description:
      "Changes a folder's `name`, `parentId` (null: the shelf root) or `description` (null clears it) on the caller’s own " +
      'shelf; send only what changes. A folder on someone else’s shelf is not found.',
    method: 'PATCH',
    path: '/api/personal-shelf/folders/[folderId]',
    params: folderParams,
    body: updateFolderSchema,
    idempotent: true,
    load: () => import('@/app/api/personal-shelf/folders/[folderId]/route'),
  },
  {
    name: 'personal-shelf-folder-delete',
    domain: 'folders',
    summary: 'Move a folder of the caller’s own shelf to the bin',
    description:
      "Moves the folder with its subfolders and documents to the bin of the caller's own shelf, restorable (`act: restore`) " +
      'until the `purgeAfter` the response names: `{ documentsBinned, foldersBinned, purgeAfter }`. A legal hold refuses it ' +
      '(409). Folder ids come from folder-list.',
    method: 'DELETE',
    path: '/api/personal-shelf/folders/[folderId]',
    params: folderParams,
    load: () => import('@/app/api/personal-shelf/folders/[folderId]/route'),
  },
  {
    name: 'personal-shelf-folder-bin-list',
    domain: 'folders',
    summary: 'List the bin of the caller’s own shelf: deleted folders and documents',
    description:
      "The bin of the caller's own shelf, newest first, paged (`nextCursor`): deleted folders, when each is " +
      'purged. An entry with `document` is one document: restore it with document-update `act: restore`; a folder with ' +
      'folder-change `act: restore`. Only its owner reads it.',
    method: 'GET',
    path: '/api/personal-shelf/bin',
    query: binListQuerySchema,
    load: () => import('@/app/api/personal-shelf/bin/route'),
  },
  {
    name: 'personal-shelf-folder-restore',
    domain: 'folders',
    summary: 'Restore a folder of the caller’s own shelf from the bin',
    description:
      'Brings a deleted folder of the caller’s own shelf back with its subfolders and documents. The response says ' +
      "`restoredTo: 'root'` when its former parent no longer exists. Folder ids come from folder-list `view: bin`.",
    method: 'POST',
    path: '/api/personal-shelf/bin/[folderId]/restore',
    params: folderParams,
    load: () => import('@/app/api/personal-shelf/bin/[folderId]/restore/route'),
  },
  {
    name: 'personal-shelf-folder-bin-purge',
    domain: 'folders',
    summary: 'Permanently delete a folder of the caller’s own shelf from the bin now',
    description:
      'Permanently deletes a binned folder of the caller’s own shelf, with its subfolders and documents, instead of waiting ' +
      'for the grace period. This cannot be undone. A legal hold refuses it with 409 without naming the hold. Folder ids ' +
      'come from folder-list `view: bin`.',
    method: 'DELETE',
    path: '/api/personal-shelf/bin/[folderId]',
    params: folderParams,
    destructive: true,
    load: () => import('@/app/api/personal-shelf/bin/[folderId]/route'),
  },
] as const satisfies readonly AgentOperation[]
