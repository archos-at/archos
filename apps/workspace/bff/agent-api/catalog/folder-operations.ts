import { mergeOperations } from '../variants'
import { binOperations } from './bins'
import { fileServerOperations } from './file-servers'
import { foldersOperations } from './folders'
import { personalShelfOperations } from './personal-shelf'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

type FolderRouteName = (typeof foldersOperations | typeof fileServerOperations | typeof binOperations | typeof personalShelfOperations)[number]['name']

const route = <const N extends FolderRouteName>(name: N) => routeNamed([...foldersOperations, ...fileServerOperations, ...binOperations, ...personalShelfOperations], name)

const onShelves = <const P extends FolderRouteName, const O extends FolderRouteName, const M extends FolderRouteName>(names: {
  project: P
  office: O
  personal: M
}) => ({
  project: route(names.project),
  office: route(names.office),
  personal: route(names.personal),
})

const LIST = MERGED_ROUTES['folder-list']
const CHANGE = MERGED_ROUTES['folder-change']

const SHELF =
  '`shelf` names whose folders: a project id (from project-list), `office_shelf` for the office shelf, or `personal` for ' +
  'the caller’s own shelf, which only its owner reaches.'

export const folderList = mergeOperations({
  name: 'folder-list',
  domain: 'folders',
  summary: 'List the folders of a project, the office shelf or the caller’s own shelf, or its bin',
  description:
    `The folder structure of a project or shelf in one call. ${SHELF} \`view\` picks what: \`folders\` (the default) is every folder the ` +
    'person may read, with its id, name, parent, path and their own access (`counts: true` adds document counts on a ' +
    'project); `bin` is the shelf’s bin, newest first and paged (`nextCursor`): deleted folders and documents, who deleted ' +
    'each and when it is purged. Folder ids feed folder-change and the `folderId` of document-list. Restore a binned ' +
    'folder with folder-change `act: restore`, a binned document with document-update `act: restore`.',
  valueText: {
    'server-linked': '`server-linked` (`projectId`) the folders of the office’s own file server a project looks into, with what files-browse calls them.',
    'server-choices': '`server-choices` (`serverId` from organization-get `view: file-servers`) the folders of a file server to link, with the likely project.',
    'server-copies': '`server-copies` (`serverId`) what was copied from a file server into projects, by whom and when.',
  },
  discriminator: 'view',
  defaultValue: 'folders',
  variants: {
    folders: {
      summary: 'The folder structure of a project or shelf, with ids, paths and access',
      ...onShelves(LIST.folders),
    },
    bin: {
      summary: 'The shelf’s bin: deleted folders and documents, newest first',
      ...onShelves(LIST.bin),
    },
    'server-linked': route(LIST['server-linked']),
    'server-choices': route(LIST['server-choices']),
    'server-copies': route(LIST['server-copies']),
  },
})

export const folderChange = mergeOperations({
  name: 'folder-change',
  domain: 'folders',
  summary: 'Create, ensure, rename, move, bin, restore or permanently delete a folder',
  description:
    `Changes the folders of one shelf. ${SHELF} \`act\` says what: \`create\` makes one folder under \`parentId\` (null: ` +
    'the root), refused when a sibling has the name; `ensure` resolves whole folder paths and creates whatever is missing, ' +
    'safe to repeat; `update` renames, moves (`parentId`) or describes a folder, sending only what changes; `bin` moves ' +
    'a folder with its subfolders and documents to the bin, restorable until the `purgeAfter` the answer names; ' +
    '`restore` brings a deleted folder back from the bin; `purge` permanently deletes a binned folder, which cannot be undone. Folder ' +
    'ids come from folder-list.',
  valueText: {
    'server-link': '`server-link` and `server-unlink` say which folders of the office’s own file server a project looks into (`projectId`, `serverId`, `folder`).',
  },
  discriminator: 'act',
  variants: {
    create: {
      summary: 'Create one folder under parentId',
      ...onShelves(CHANGE.create),
    },
    ensure: {
      summary: 'Resolve folder paths, creating the missing ones',
      ...onShelves(CHANGE.ensure),
    },
    update: {
      summary: 'Rename, move or describe a folder',
      ...onShelves(CHANGE.update),
    },
    bin: {
      summary: 'Move a folder with its contents to the bin',
      ...onShelves(CHANGE.bin),
    },
    restore: {
      summary: 'Bring a binned folder back',
      ...onShelves(CHANGE.restore),
    },
    purge: {
      summary: 'Permanently delete a binned folder',
      ...onShelves(CHANGE.purge),
    },
    'server-link': route(CHANGE['server-link']),
    'server-unlink': route(CHANGE['server-unlink']),
  },
})

export const folderMergedOperations = [folderList, folderChange] as const
