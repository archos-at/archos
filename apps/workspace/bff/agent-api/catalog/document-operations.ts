import { mergeOperations } from '../variants'
import { baseKnowledgeOperations } from './base-knowledge'
import { bimOperations } from './bim'
import { conversationsOperations } from './conversations'
import { documentRoomOperations } from './document-rooms'
import { planDrawingOperations } from './plan-drawings'
import { documentsOperations } from './documents'
import { linkImportOperations } from './link-import'
import { fileServerOperations } from './file-servers'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { organizationOperations } from './organization'
import { pageOperations } from './pages'
import { projectsOperations } from './projects'
import { reviewOperations } from './review'
import { routesNamed } from './route-named'
import { sheetRevisionOperations } from './sheet-revisions'

const ROUTES = [
  ...documentsOperations,
  ...linkImportOperations,
  ...pageOperations,
  ...foldersOperations,
  ...fileServerOperations,
  ...reviewOperations,
  ...documentRoomOperations,
  ...planDrawingOperations,
  ...sheetRevisionOperations,
  ...bimOperations,
  ...baseKnowledgeOperations,
  ...organizationOperations,
  ...projectsOperations,
  ...conversationsOperations,
] as const

const DOCUMENT_ID = '`id`, a document id from document-list, workspace-search or document-find'

export const documentList = mergeOperations({
  name: 'document-list',
  domain: 'documents',
  summary: 'List what a shelf holds: its documents, counts per folder, the sheet index, the upload history, and held files',
  description:
    'What a project, the office shelf or the person’s own shelf holds, a page at a time (pass `nextCursor` back as ' +
    '`cursor`). `view`: `documents` (the default) the documents with name, folder, author, state and version, of one ' +
    '`shelf`, narrowed by `folderId`, `q`, `state` ' +
    'or `since` (added from a day on, or days back such as -7d); their ids feed document-get, document-read and document-update. `summary` counts them per folder ' +
    'and reading state, cheaper than paging the list. `sheets` is a project’s sheet index (`projectId`): ' +
    'one row per drawing page with the drawing number, revision index, scale and storey its title block states. ' +
    '`uploads` names the files that came into a project lately, who uploaded them, where to and when, also `since` a day; `upload-batch` what one upload held and what ' +
    'the screening kept back (`id`, the batch id; only its uploader reads it); `arriving` which of the person’s uploads are still being read. `quarantine` lists the ' +
    'documents upload screening holds back that the person may allow or delete. To find documents by what they say, ' +
    'use workspace-search.',
  discriminator: 'view',
  defaultValue: 'documents',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-list']),
})

export const documentGet = mergeOperations({
  name: 'document-get',
  domain: 'documents',
  summary: 'Read one document: its listing row, reading status, a download or preview link, its bytes, or why it is held',
  description:
    `One document (${DOCUMENT_ID}). \`view\`: \`row\` (the default) its name, folder, tags, reading status, version ` +
    'summary and `projectId` (null on the office shelf); `status` how far reading and indexing are: poll it after an ' +
    'upload, and read a `failed` one again with document-reingest; `download` a link to the current file the person ' +
    'opens, valid for minutes (`format: pdf` links the PDF rendition of an office document or a DXF drawing); ' +
    '`preview` a link to an inline preview; `file` the bytes themselves, the current pages as PDF or image, or a ' +
    'version’s own file (`versionId` from document-version-get), up to 5 MiB; `quarantine` why upload screening ' +
    'holds the document and who may allow it; `run-file` the pages of a file a script-run returned (`id`: its ' +
    '`stagedFileId`), PDF or image, up to 5 MiB, while its link lives. What a document says: document-read, passage-read or knowledge-search.',
  valueText: {
    'page-picture': '`page-picture` is one page as a JPEG.',
    'server-file': '`server-file` is a file on the office’s own server (`projectId`, `path` from files-browse), read without keeping it, up to 5 MiB outside a script. `serverOrigin.at` in `view: status` is the one a document is a copy of; its newer index has another name there (files-browse `glob`).',
    'page-rendition': '`page-rendition` draws a page people write here as they see it, as PDF; to look at it yourself take document-look.',
  },
  discriminator: 'view',
  defaultValue: 'row',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-get']),
})

export const documentRead = mergeOperations({
  name: 'document-read',
  domain: 'documents',
  summary: 'Read what a document holds: a text file’s text, what was seen on a drawing, its building model, the rooms of a PDF drawing, what was drawn over a plan',
  description:
    `What one document holds, read from the stored file (${DOCUMENT_ID}), by \`how\`. The passages of any ` +
    'document: passage-read or knowledge-search; a page as an image: document-look.',
  valueText: {
    text: '`text` the text of a plain text, Markdown or CSV file (any other type answers 415, naming where to read it).',
    page: '`page` a wiki page with its links, before you edit it.',
    'page-sources': '`page-sources` the sources a wiki page cites, and which quotes no longer stand there.',
    visual: '`visual` what the visual reading saw on the pages of a drawing or image.',
    model: '`model` the building model record behind an IFC document (question the model with bim-model-query).',
    rooms: '`rooms` the rooms read on each page of a PDF drawing’s current version, with outline, area and how it was measured.',
    'rooms-export': '`rooms-export` those rooms as an Excel room list.',
    drawings: '`drawings` what people and the agent drew over a plan, on the current version or an older one.',
    'drawings-pdf': '`drawings-pdf` the plan as a PDF with those drawings in it.',
  },
  discriminator: 'how',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-read']),
})

export const documentFind = mergeOperations({
  name: 'document-find',
  domain: 'documents',
  summary: 'Find documents by file name, check which file names a shelf already holds before an upload, find what a new file replaces or passages like one; check quotes against their documents; complete or export a search',
  description:
    'Read-only lookups beside workspace-search. With `names` on one `shelf`, `mode`: `name` resolves exact file names to listing rows (a name without a ' +
    'match is absent); `name-match` says which names the shelf already holds, with id, size and content hash, before ' +
    'files are added; `revision-candidates` lists the documents each new file could be the next revision of (link one ' +
    'with document-revision-change; ask the person first unless it is `unambiguous`). `similar-passage` finds passages like a given one (`document`, `passage`) in every ' +
    'project the person may read, grouped by project and document, and for a file of their own shelf on that shelf too. `suggest` completes one workspace-search filter ' +
    'from the values the documents hold; `export` gives the documents a workspace-search question finds as a drawing ' +
    'register file (`format`: csv or xlsx). Search by meaning or content with workspace-search.',
  valueText: {
    quotes:
      '`quotes` checks that `quotes` stand word for word in their documents, and on which page: do it before you answer from the person’s documents.',
    'on-server': '`on-server` finds files on the office’s own server by the words in their name (`text`), over every project the person may open; workspace-search does not look there.',
  },
  discriminator: 'mode',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-find']),
})

export const documentUpload = mergeOperations({
  name: 'document-upload',
  domain: 'documents',
  summary: 'Make a page or take one over from Notion, upload a file to a project, the office shelf or the caller’s own shelf, attach one to a conversation, add the next revision of a sheet or base knowledge, replace a draft’s file, or file a drawn diagram',
  description:
    'Makes a page, or stores one file, `files[0]` as { name, mimeType, contentBase64 }, within the size each value states. `as`: ' +
    '`page` a page people write on, new or taken over from Notion with the text its fetch answered (`title`, `markdown`; a JSON body, no file): ' +
    'a Notion page, notes and minutes are pages, not Word files; `file` (the default) onto one `shelf`, ' +
    'optionally into `folderId` (from folder-list); `page-copy` a second page beside one (`id`), with the same text; `conversation` onto one conversation only, outside every shelf ' +
    '(`fields.conversationId`); `revision` as the next revision of a sheet, kept under its name (`id`, ' +
    'the older document); `draft` replaces the file of a draft version that is not text (`id`, `versionId` ' +
    'from document-version-get, `fields.ifMatch` its `contentHash`; a draft’s text is document-version-change `act: edit`); `diagram` files an SVG diagram with its mermaid or excalidraw source into a project ' +
    '(`projectId`; a JSON body, no file); `base-knowledge` a standard, commentary or directive into the ' +
    'office’s base knowledge, read once a person confirms it; `edition` a newer edition of a base-knowledge entry ' +
    '(`entryId`); `web` files behind public links into a project (`projectId`, `links`; a JSON body, no file). An outside agent with the file on its own disk asks for an upload link instead of sending base64, ' +
    'PUTs the bytes to it, then files them with `as: file` and the `stagedFileId` it answered. Follow a stored file’s reading with ' +
    'document-get `view: status`; announce an upload of many files with document-upload-batch.',
  valueText: {
    server:
      '`server` copies files of the office’s own server into the project (`projectId`, `paths` under /server/ from files-browse, up to 50), when the person wants them ' +
      'there; an answer needs no copy. More than ten: first show the person the list, each file with its reason, and send `confirmed: true` after their yes. Offers, price lists, contracts, fees, wages and personnel files only ' +
      'when they ask for that very file. Again for a file that changed there makes the next version; for one that lies elsewhere now under the same name, add `documentId`.',
    'to-server':
      '`to-server` is the other way: a copy of a document of the project (`documentId`) as a new file in a linked folder of that server (`path`), once a person said yes.',
  },
  discriminator: 'as',
  defaultValue: 'file',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-upload']),
})

export const documentUploadBatch = mergeOperations({
  name: 'document-upload-batch',
  domain: 'documents',
  summary: 'Announce an upload of many files before the first, and seal it after the last',
  description:
    'A batch groups the files of one upload, so the server knows when all of them are read and keeps the upload ' +
    'history. `act`: `open` before the first file, with a fresh UUID `id`, the `scope` (project, office_shelf or ' +
    'session), `projectId` for a project and `expectedCount`; send that id as `uploadBatchId` with each ' +
    'document-upload; `seal` after the last file (`id`, the same UUID), counting the files that wrote no ' +
    'row. Only the uploader seals it or reads it back (document-list `view: upload-batch`).',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-upload-batch']),
})

export const documentUpdate = mergeOperations({
  name: 'document-update',
  domain: 'documents',
  summary:
    'Change one document: rename, move to another folder, tag, archive, delete to the bin, restore, delete for good, declare its role, ' +
    'ask to allow a held upload; bin the documents a cleanup chose',
  description:
    `One change to one document per call (${DOCUMENT_ID}); \`act\` says which, so each is judged on its own. ` +
    '`rename` sets the name shown (`displayName`, null shows the file name again); `move` files it in a folder ' +
    '(`folderId` from folder-list, null for the shelf’s root); `arrange-page` nests a wiki page in another (`parentId`, null takes it out) or gives it an emoji (`icon`); `tags` replaces its tags from the fixed vocabulary; ' +
    '`archive` takes it out of the working set, file and versions kept, and `unarchive` brings it back; `bin` deletes ' +
    'it restorably into its shelf’s bin and `restore` brings it back; `delete-permanently` erases it with its versions ' +
    'and cannot be undone; `request-allow` asks the reviewers to let a held upload through. On a project ' +
    '(`projectId`): `role` declares which document is the building permit, the site plan and so on (`documentId`, ' +
    '`role`), `role-clear` removes one binding (`bindingId` from project-get `view: document-roles`), `cleanup` ' +
    'bins the documents the person chose from project-check `check: cleanup`. Read it again with document-reingest; ' +
    'many documents at once with file-run-start.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-update']),
})

export const documentReingest = mergeOperations({
  name: 'document-reingest',
  domain: 'documents',
  summary: 'Read a document again or stop its reading',
  description:
    'Reading (ingestion) turns a file into the text, facts and passages answers draw on. `act`: `reingest` (the ' +
    'default) queues one document again, after a failed read (`id`, a document id); `cancel` stops one still ' +
    'queued or being read, the file kept. Each answers at once; follow a document with document-get `view: status`.',
  discriminator: 'act',
  defaultValue: 'reingest',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-reingest']),
})

export const documentMergedOperations = [
  documentList,
  documentGet,
  documentRead,
  documentFind,
  documentUpload,
  documentUploadBatch,
  documentUpdate,
  documentReingest,
] as const
