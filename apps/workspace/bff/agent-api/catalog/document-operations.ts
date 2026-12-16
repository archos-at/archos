import { mergeOperations } from '../variants'
import { baseKnowledgeOperations } from './base-knowledge'
import { bimOperations } from './bim'
import { conversationsOperations } from './conversations'
import { documentRoomOperations } from './document-rooms'
import { documentsOperations } from './documents'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { organizationOperations } from './organization'
import { projectsOperations } from './projects'
import { reviewOperations } from './review'
import { routeNamed } from './route-named'
import { sheetRevisionOperations } from './sheet-revisions'

const ROUTES = [
  ...documentsOperations,
  ...foldersOperations,
  ...reviewOperations,
  ...documentRoomOperations,
  ...sheetRevisionOperations,
  ...bimOperations,
  ...baseKnowledgeOperations,
  ...organizationOperations,
  ...projectsOperations,
  ...conversationsOperations,
] as const

type DocumentRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends DocumentRouteName>(name: N) => routeNamed(ROUTES, name)

const LIST_ROUTES = MERGED_ROUTES['document-list']
const GET_ROUTES = MERGED_ROUTES['document-get']
const READ_ROUTES = MERGED_ROUTES['document-read']
const FIND_ROUTES = MERGED_ROUTES['document-find']
const UPLOAD_ROUTES = MERGED_ROUTES['document-upload']
const UPLOAD_BATCH_ROUTES = MERGED_ROUTES['document-upload-batch']
const UPDATE_ROUTES = MERGED_ROUTES['document-update']
const REINGEST_ROUTES = MERGED_ROUTES['document-reingest']

const DOCUMENT_ID = '`params.id`, a document id from document-list, workspace-search or document-find'

export const documentList = mergeOperations({
  name: 'document-list',
  domain: 'documents',
  summary: 'List what a shelf holds: its documents, counts per folder, the sheet index, the upload history, held files and pending deletions',
  description:
    'What a project, the office shelf or the person’s own shelf holds, a page at a time (pass `nextCursor` back as ' +
    '`cursor`). `view`: `documents` (the default) the documents with name, folder, author, state and version, by ' +
    '`query.projectId` (from project-list) or `query.scope` (`office_shelf`, `personal`), narrowed by `folderId`, `q` ' +
    'or `state`; their ids feed document-get, document-read and document-update. `summary` counts them per folder ' +
    'and reading state, cheaper than paging the list. `sheets` is a project’s sheet index (`params.id`, a project id): ' +
    'one row per drawing page with the drawing number, revision index, scale and storey its title block states. ' +
    '`uploads` says who brought how many files into a project and when; `upload-batch` what one upload held and what ' +
    'the screening kept back (`params.id`, the batch id; only its uploader reads it). `quarantine` lists the ' +
    'documents upload screening holds back that the person may allow or delete; `deletions` the office’s pending and ' +
    'failed deletions (compliance permission). To find documents by what they say, use workspace-search.',
  discriminator: 'view',
  defaultValue: 'documents',
  variants: {
    documents: route(LIST_ROUTES.documents),
    summary: route(LIST_ROUTES.summary),
    sheets: route(LIST_ROUTES.sheets),
    uploads: route(LIST_ROUTES.uploads),
    'upload-batch': route(LIST_ROUTES['upload-batch']),
    quarantine: route(LIST_ROUTES.quarantine),
    deletions: route(LIST_ROUTES.deletions),
  },
})

export const documentGet = mergeOperations({
  name: 'document-get',
  domain: 'documents',
  summary: 'Read one document: its listing row, reading status, a download or preview link, its bytes, or why it is held',
  description:
    `One document (${DOCUMENT_ID}). \`view\`: \`row\` (the default) its name, folder, tags, reading status, version ` +
    'summary and `projectId` (null on the office shelf); `status` how far reading and indexing are: poll it after an ' +
    'upload, and read a `failed` one again with document-reingest; `download` a link to the current file the person ' +
    'opens, valid for minutes (`query.format: pdf` links the PDF rendition of an office document or a DXF drawing); ' +
    '`preview` a link to an inline preview; `file` the bytes themselves, the current pages as PDF or image, or a ' +
    'version’s own file (`query.versionId` from document-version-get), up to 5 MiB; `quarantine` why upload screening ' +
    'holds the document and who may allow it. What a document says: document-read, passage-read or knowledge-search.',
  discriminator: 'view',
  defaultValue: 'row',
  variants: {
    row: route(GET_ROUTES.row),
    status: route(GET_ROUTES.status),
    download: route(GET_ROUTES.download),
    preview: route(GET_ROUTES.preview),
    file: route(GET_ROUTES.file),
    thumbnail: route(GET_ROUTES.thumbnail),
    quarantine: route(GET_ROUTES.quarantine),
  },
})

export const documentRead = mergeOperations({
  name: 'document-read',
  domain: 'documents',
  summary: 'Read what a document holds: a text file’s text, what was seen on a drawing, its building model, the rooms of a PDF drawing',
  description:
    `What one document holds, read from the stored file (${DOCUMENT_ID}). \`how\`: \`text\` the text of a plain ` +
    'text, Markdown or CSV file (any other type answers 415, naming where to read it); `visual` what the visual ' +
    'reading saw on the pages of a drawing or image; `model` the building model record behind an IFC document ' +
    '(question the model with bim-model-query); `rooms` the rooms read on each page of a PDF drawing’s current ' +
    'version, with outline, area and how it was measured; `rooms-export` those rooms as an Excel room list. The ' +
    'values for PDF drawings need the drawing-measure feature. The passages of any document: passage-read or ' +
    'knowledge-search; a page as an image: document-look.',
  discriminator: 'how',
  variants: {
    text: route(READ_ROUTES.text),
    visual: route(READ_ROUTES.visual),
    model: route(READ_ROUTES.model),
    rooms: route(READ_ROUTES.rooms),
    'rooms-export': route(READ_ROUTES['rooms-export']),
    calibrations: route(READ_ROUTES.calibrations),
    measure: route(READ_ROUTES.measure),
  },
})

export const documentFind = mergeOperations({
  name: 'document-find',
  domain: 'documents',
  summary: 'Find documents by file name, check which file names a shelf already holds before an upload, find what a new file replaces or passages like one; complete or export a search',
  description:
    'Read-only lookups beside workspace-search. With `names` on a project (`projectId`, from project-list) or the ' +
    'office shelf (`scope: office_shelf`), `mode`: `name` resolves exact file names to listing rows (a name without a ' +
    'match is absent); `name-match` says which names the shelf already holds, with id, size and content hash, before ' +
    'files are added; `revision-candidates` lists the documents each new file could be the next revision of (link one ' +
    'with document-revision-change). `similar-passage` finds passages like a given one (`document`, `passage`) in every ' +
    'project the person may read, grouped by project and document. `suggest` completes one workspace-search filter ' +
    'from the values the documents hold; `export` gives the documents a workspace-search question finds as a drawing ' +
    'register file (`query.format`: csv or xlsx). Search by meaning or content with workspace-search.',
  discriminator: 'mode',
  variants: {
    name: route(FIND_ROUTES.name),
    'name-match': route(FIND_ROUTES['name-match']),
    'revision-candidates': route(FIND_ROUTES['revision-candidates']),
    'similar-passage': route(FIND_ROUTES['similar-passage']),
    suggest: route(FIND_ROUTES.suggest),
    export: route(FIND_ROUTES.export),
  },
})

export const documentUpload = mergeOperations({
  name: 'document-upload',
  domain: 'documents',
  summary: 'Upload a file to a project or the office shelf, attach one to a conversation, add the next revision of a sheet or base knowledge, or file a drawn diagram',
  description:
    'Stores one file, `body.files[0]` as { name, mimeType, contentBase64 }, within the size each value states. `as`: ' +
    '`file` (the default) onto a shelf, `body.fields.projectId` (from project-list) or `scope: office_shelf`, ' +
    'optionally into `folderId` (from folder-list); `conversation` onto one conversation only, outside every shelf ' +
    '(`body.fields.conversationId`); `revision` as the next revision of a sheet, kept under its name (`params.id`, ' +
    'the older document); `diagram` files an SVG diagram with its mermaid or excalidraw source into a project ' +
    '(`params.id`, a project id; a JSON body, no file); `base-knowledge` a standard, commentary or directive into the ' +
    'office’s base knowledge, read once a person confirms it; `edition` a newer edition of a base-knowledge entry ' +
    '(`params.entryId`). An outside agent with the file on its own disk asks for an upload link instead of sending base64, ' +
    'PUTs the bytes to it, then files them with `as: file` and the `stagedFileId` it answered. Follow a stored file’s reading with ' +
    'document-get `view: status`; announce an upload of many files with document-upload-batch.',
  discriminator: 'as',
  defaultValue: 'file',
  variants: {
    file: route(UPLOAD_ROUTES.file),
    conversation: route(UPLOAD_ROUTES.conversation),
    revision: route(UPLOAD_ROUTES.revision),
    diagram: route(UPLOAD_ROUTES.diagram),
    'base-knowledge': route(UPLOAD_ROUTES['base-knowledge']),
    edition: route(UPLOAD_ROUTES.edition),
    link: route(UPLOAD_ROUTES.link),
  },
})

export const documentUploadBatch = mergeOperations({
  name: 'document-upload-batch',
  domain: 'documents',
  summary: 'Announce an upload of many files before the first, and seal it after the last',
  description:
    'A batch groups the files of one upload, so the server knows when all of them are read and keeps the upload ' +
    'history. `act`: `open` before the first file, with a fresh UUID `id`, the `scope` (project, office_shelf or ' +
    'session), `projectId` for a project and `expectedCount`; send that id as `uploadBatchId` with each ' +
    'document-upload; `seal` after the last file (`params.id`, the same UUID), counting the files that wrote no ' +
    'row. Only the uploader seals it or reads it back (document-list `view: upload-batch`).',
  discriminator: 'act',
  variants: {
    open: route(UPLOAD_BATCH_ROUTES.open),
    seal: route(UPLOAD_BATCH_ROUTES.seal),
  },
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
    '(`folderId` from folder-list, null for the shelf’s root); `tags` replaces its tags from the fixed vocabulary; ' +
    '`archive` takes it out of the working set, file and versions kept, and `unarchive` brings it back; `bin` deletes ' +
    'it restorably into its shelf’s bin and `restore` brings it back; `delete-permanently` erases it with its versions ' +
    'and cannot be undone; `request-allow` asks the reviewers to let a held upload through. On a project (`params.id`, ' +
    'a project id): `role` declares which document is the building permit, the site plan and so on (`documentId`, ' +
    '`role`), `role-clear` removes one binding (`params.bindingId` from project-get `view: document-roles`), `cleanup` ' +
    'bins the documents the person chose from project-check `check: cleanup`. Read it again with document-reingest; ' +
    'many documents at once with file-run-start.',
  discriminator: 'act',
  variants: {
    rename: route(UPDATE_ROUTES.rename),
    move: route(UPDATE_ROUTES.move),
    tags: route(UPDATE_ROUTES.tags),
    archive: route(UPDATE_ROUTES.archive),
    unarchive: route(UPDATE_ROUTES.unarchive),
    bin: route(UPDATE_ROUTES.bin),
    restore: route(UPDATE_ROUTES.restore),
    'delete-permanently': route(UPDATE_ROUTES['delete-permanently']),
    role: route(UPDATE_ROUTES.role),
    'role-clear': route(UPDATE_ROUTES['role-clear']),
    'request-allow': route(UPDATE_ROUTES['request-allow']),
    cleanup: route(UPDATE_ROUTES.cleanup),
  },
})

export const documentReingest = mergeOperations({
  name: 'document-reingest',
  domain: 'documents',
  summary: 'Read a document again or stop its reading; rebuild a project’s search index; read every failed document again',
  description:
    'Reading (ingestion) turns a file into the text, facts and passages answers draw on. `act`: `reingest` (the ' +
    'default) queues one document again, after a failed read (`params.id`, a document id); `cancel` stops one still ' +
    'queued or being read, the file kept; `reindex-project` rebuilds the search passages of every document of a ' +
    'project (`params.id`, a project id) when answers miss documents on its shelf; `reingest-failed` queues every ' +
    'document of the office that could not be read (settings permission). Each answers at once; follow a document ' +
    'with document-get `view: status`.',
  discriminator: 'act',
  defaultValue: 'reingest',
  variants: {
    reingest: route(REINGEST_ROUTES.reingest),
    cancel: route(REINGEST_ROUTES.cancel),
    'reindex-project': route(REINGEST_ROUTES['reindex-project']),
    'reingest-failed': route(REINGEST_ROUTES['reingest-failed']),
  },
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
