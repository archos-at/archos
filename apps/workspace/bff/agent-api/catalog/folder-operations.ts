import { mergeOperations } from '../variants'
import { binOperations } from './bins'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

type FolderRouteName = (typeof foldersOperations | typeof binOperations)[number]['name']

const route = <const N extends FolderRouteName>(name: N) => routeNamed([...foldersOperations, ...binOperations], name)

const onShelves = <const P extends FolderRouteName, const O extends FolderRouteName>(names: { project: P; office: O }) => ({
  project: route(names.project),
  office: route(names.office),
})

const LIST = MERGED_ROUTES['folder-list']
const CHANGE = MERGED_ROUTES['folder-change']

const SHELF =
  '`shelf` names whose folders: a project id (from project-list), or `office_shelf` for the office shelf.'

export const folderList = mergeOperations({
  name: 'folder-list',
  domain: 'folders',
  summary: 'List the folders of a project or the office shelf, or its bin',
  description:
    `The folder tree of one shelf in one call. ${SHELF} \`view\` picks what: \`folders\` (the default) is every folder the ` +
    'person may read, with its id, name, parent, path and their own access (`query.counts: true` adds document counts on a ' +
    'project); `bin` is the shelf’s bin, newest first and paged (`nextCursor`): deleted folders and documents, who deleted ' +
    'each and when it is purged. Folder ids feed folder-change and the `folderId` of document-list. Restore a binned ' +
    'folder with folder-change `act: restore`, a binned document with document-restore.',
  discriminator: 'view',
  defaultValue: 'folders',
  onShelf: true,
  variants: {
    folders: {
      summary: 'The shelf’s folder tree, with ids, paths and access',
      ...onShelves(LIST.folders),
    },
    bin: {
      summary: 'The shelf’s bin: deleted folders and documents, newest first',
      ...onShelves(LIST.bin),
    },
  },
})

export const folderChange = mergeOperations({
  name: 'folder-change',
  domain: 'folders',
  summary: 'Create, ensure, rename, move, bin, restore or purge a folder',
  description:
    `Changes the folders of one shelf. ${SHELF} \`act\` says what: \`create\` makes one folder under \`parentId\` (null: ` +
    'the root), refused when a sibling has the name; `ensure` resolves whole folder paths and creates whatever is missing, ' +
    'safe to repeat; `update` renames, moves (`parentId`) or describes a folder, sending only what changes; `bin` moves ' +
    'a folder with its subfolders and documents to the bin, restorable until the `purgeAfter` the answer names; ' +
    '`restore` brings a deleted folder back from the bin; `purge` deletes a binned folder for good, which cannot be undone. Folder ' +
    'ids come from folder-list. describe-operation with `variant` shows one act’s input.',
  discriminator: 'act',
  onShelf: true,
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
      summary: 'Delete a binned folder for good',
      ...onShelves(CHANGE.purge),
    },
  },
})

export const folderMergedOperations = [folderList, folderChange] as const
