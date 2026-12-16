import { mergeOperations } from '../variants'
import { binOperations } from './bins'
import { foldersOperations } from './folders'
import { routeNamed } from './route-named'

const route = <const N extends (typeof foldersOperations | typeof binOperations)[number]['name']>(name: N) =>
  routeNamed([...foldersOperations, ...binOperations], name)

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
      project: route('project-folder-list'),
      office: route('office-shelf-folder-list'),
    },
    bin: {
      summary: 'The shelf’s bin: deleted folders and documents, newest first',
      project: route('project-folder-bin-list'),
      office: route('office-shelf-folder-bin-list'),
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
      project: route('project-folder-create'),
      office: route('office-shelf-folder-create'),
    },
    ensure: {
      summary: 'Resolve folder paths, creating the missing ones',
      project: route('project-folder-ensure'),
      office: route('office-shelf-folder-ensure'),
    },
    update: {
      summary: 'Rename, move or describe a folder',
      project: route('project-folder-update'),
      office: route('office-shelf-folder-update'),
    },
    bin: {
      summary: 'Move a folder with its contents to the bin',
      project: route('project-folder-delete'),
      office: route('office-shelf-folder-delete'),
    },
    restore: {
      summary: 'Bring a binned folder back',
      project: route('project-folder-restore'),
      office: route('office-shelf-folder-restore'),
    },
    purge: {
      summary: 'Delete a binned folder for good',
      project: route('project-folder-bin-purge'),
      office: route('office-shelf-folder-bin-purge'),
    },
  },
})

export const folderMergedOperations = [folderList, folderChange] as const
