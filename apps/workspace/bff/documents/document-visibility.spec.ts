// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**

import { readFileSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import ts from 'typescript-api'
import { describe, expect, it } from 'vitest'
import { asWrittenAndAsRead } from '@/test-utils/source-text'
import { SOURCE_DIRS, srcKey, srcPath } from '@/test-utils/source-tree'

const PREDICATE = 'documentVisibleTo'

const SEES_EVERY_ROW: Record<string, string> = {
  'lib/documents/repository/quarantine-and-retry.ts#listQuarantinedDocuments':
    "The reviewers' queue: held rows are what it lists, and `listQuarantineQueue` authorizes each row with `mayReviewQuarantine`.",

  'lib/documents/repository/quarantine-and-retry.ts#listFailedDocumentPageInOrg':
    'Sweep: the failed-ingestion rescan re-dispatches each id through `reingestDocument`. Ids only, to a job.',
  'lib/session-documents/repository.ts#listSessionDocumentsForCleanup':
    "Discarding a chat erases every attachment's objects, held ones first among them.",

  'lib/search/facets-repository.ts#listShelfDocumentsForProjection':
    "Sweep: the search projection's backstop walks a shelf's ids to rewrite their derived rows (ADR-0136). Ids to a job; every search joins the rows under the reader's predicate.",
  'lib/search/facets-repository.ts#listCollectionDocumentsForProjection':
    "The search projection: the ids of the documents a settled Fassung replaces, by id or file name, so their derived rows say so (ADR-0136). Ids to the projector; every search joins the rows under the reader's predicate.",
  'lib/search/document-repository.ts#nameSharedInCollection':
    "Whether another uploaded document in the collection carries a search hit's file name, so a passage the index stored without a document id is handed to neither: an existence check over every row, held ones included, that returns nothing.",
  'lib/search/facets-repository.ts#shelfSourceFingerprints':
    "Staleness probe: a count and newest change per shelf, compared with the projection's last sync. Numbers to a job, nothing to a person.",

  'lib/documents/repository/lookup.ts#documentIdsExisting':
    "The sharing registry's `exists`: the orphan sweep deletes grants of documents that are gone, and a held one is not.",
  'lib/documents/repository/lookup.ts#listDocumentIdsForProject':
    "The sharing registry's `listIdsInProject`: a leaver's grants go on every document of the project, held ones included.",
  'lib/sharing/repository.ts#deleteOrphanedGrants': 'Orphan sweep: NOT EXISTS over every row, or a held document loses its grants.',
  'lib/inbox/inbox-item-writes.ts#deleteOrphanedInboxItems': 'Orphan sweep: NOT EXISTS over every row, or a held document loses its inbox rows.',
  'lib/inbox/inbox-item-queries.ts#projectScopePredicate':
    "Narrows the recipient's own inbox rows to one project; the row exists either way and is redacted at read time by its target's access check.",
  'lib/inbox/inbox-deleted-projects.ts#aboutTheProjectOrItsDocuments':
    'Ends and returns the inbox rows of a deleted project: a held document is part of it too, or its rows stay open. Ids only, no document leaves.',
  'lib/mentions/repository.ts#deleteOrphanedMentionRequests':
    'Orphan sweep: NOT EXISTS over every row, or a held document loses its mention requests.',
  'lib/documents/version-repository/content-swap.ts#fileIsUnnamed':
    "Whether any row still names a file before it is forgotten: a held row's file must not be.",
  'lib/projects/cleanup-repository.ts#deleteEmptyCreatedFolder':
    'Undo of a clean-out: removes a folder only when NO document is filed in it, held ones included.',

  'lib/annotations/repository.ts#currentVersionHeld':
    "A writer's insert, its document already authorized by `createAnnotation`, re-reads under the document's lock only which Fassung is current (`requireStillCurrent`): no row leaves it, and a row it cannot find refuses the insert.",
  'lib/pages/repository.ts#replacePageLinks':
    "Which of the documents a page links to exist in its office, so its links can be kept. Ids into `page_links`, nothing back; `refsFor` names a linked document only to a reader who may open it.",
  'lib/pages/repository.ts#listChildPageIds':
    'Which pages lie inside a page, in the order they were made. Ids only, to `readWikiPage`, whose `refsFor` keeps the ones the reader may open.',
  'lib/pages/repository.ts#listUntimedAgentEdits':
    'Sweep: the pages whose agent edit no clock was started for, so they become current like the others. Ids to `settlePage`, which screens the text first; nothing to a person.',
  'lib/annotations/view-backfill.ts#cameraLessPage':
    "Sweep: the backfill frames every stored view without a camera, on held documents too, since a view's camera is not shown until its document is. Storage keys to a job, nothing to a person.",
  'lib/files/adopt-stored.ts#housingOf':
    'The switch to the file service moves the bytes of every row still under an old key into a file, held documents and their versions, photos and views too, filed under their document\'s home. Keys and file ids to the service, never to a person.',
  'lib/documents/forget-repository.ts#listFileIdsOnlyOf':
    'Which files only the document being deleted names, held or not, so the file service forgets exactly those. File ids only, to the service, never to a person.',
  'lib/documents/declare-repository.ts#listDocumentIdsUnderPaths':
    'Which documents lie under a renamed or removed folder, held ones too, so the file service files each under its new path. Ids only, to the service, never to a person.',
  'lib/documents/declare-repository.ts#listShelfDocumentIds':
    "Which documents a project holds, held ones too, so each is declared with the project's changed facts. Ids only, to the service, never to a person.",
  'lib/documents/declare-repository.ts#listOrganizationDocumentIds':
    'The scheduled reconcile declares every document an organisation keeps, held ones too, so the file service agrees with the rows. Ids only, to the service, never to a person.',
  'lib/documents/declare-repository.ts#listOrganizationsWithDocuments':
    'Which organizations keep a document at all, so the scheduled reconcile declares each one. Organization ids only, to a job.',
  'lib/storage/repository.ts#countDocumentsByOrganization': 'How many documents each organization keeps, for the platform view and the hourly alert. A number per organization.',

  'lib/documents/placement-repository.ts#listPlacementRows':
    "Placement moves every document whose folder's access changed into the right collection, held ones too, or a held file stays in a collection readers it should not have can search once it passes.",
  'lib/projects/folder-bin-repository.ts#listDocumentIdsInFolders': 'The Papierkorb moves a folder with every document in it.',
  'lib/projects/subpage-bin-repository.ts#listLivingSubpages':
    'Deleting a page takes the pages inside it along, held ones too; `lib/projects/subpage-bin.ts` asks for each whether the person may delete it. Ids only.',
  'lib/projects/subpage-bin-repository.ts#emptySubpageHolder': 'Restoring puts back every page that went along, held ones too.',
  'lib/projects/bin-live.ts#pagesAmong': 'Which of the documents just binned or restored are pages, so their open rooms are told. Ids only.',
  'lib/office-shelf/project-norms/repository.ts#binnedOfficeDocuments':
    "Which office shelf copies a project's norm references name lie in the Papierkorb, so the reference reads as removed. Ids only.",
  'lib/projects/folder-bin-repository.ts#listDocumentPageInFolders':
    'The Papierkorb purges every document of a folder, read in pages.',
  'lib/projects/folder-derived-repository.ts#listReportsDerivedFrom':
    "The agent's own reports drawn from a purged folder: the purge marks every one of them, and none of them is an upload.",
  'lib/authz/folder-access-repository.ts#listProjectDocumentCollections':
    'Which retrieval collections a project uses, for folder access decisions. Collection names, never a document.',
  'lib/authz/folder-access-repository.ts#countIfcDocumentsInFolders':
    'Refuses restricting a folder that holds an IFC model, held or not: the guard is about the building data, which exists either way.',

  'lib/tasks/repository.ts#findSubjectDocumentPlaces':
    "A revision task's document's project and folder, never its content: the folder decides who may see the TASK, and a held document's folder decides it as well as a screened one's.",
  'lib/conversations/restricted-use-repository.ts#listRevisionSubjectFolders':
    "The current folder of the document a revision task in this thread revises, to judge who may read the THREAD; only the folder id leaves the query, and a held document's folder restricts as well as a screened one's.",

  'lib/upload-batches/repository.ts#batchIdsOfDocuments': 'The settle hook: which batches the rows a reconcile moved belong to. Ids only.',
  'lib/upload-batches/repository.ts#listInFlightBatchDocuments': 'The upload sweep reconciles in-flight rows, held by definition.',
  'lib/upload-batches/repository.ts#completeSettledBatches': 'Closes batches whose rows all came to rest. No row leaves.',
  'lib/upload-batches/repository.ts#forgetEmptyUploadBatch': 'Takes back a batch only while no row at all names it, held ones included. No row leaves.',
  'lib/upload-batches/repository.ts#latestBatchDocumentAt':
    'The upload sweep: when the last row came into an unsealed batch, held or not. A timestamp only.',
}

const KEYED_BY_A_READ_DOCUMENT: Record<string, string> = {
  'lib/documents/repository/levels.ts#lastEditOfPageOrNewestVersion|documentVersions':
    'When the newest version of a listed row was made, to order the level by. A subquery on the row that `listingWhere` admits for this reader in the same statement.',
  'lib/documents/repository/ingest-state.ts#listDeclarableDocuments|documentVersions':
    'The file id and hash of the published version of the row the same query reads under `internalRead(\'ingest\')`, for its declaration to the file service. Ids and a hash to a service, nothing to a person.',
  'lib/documents/repository/ingest-state.ts#listDeclarableDocuments|bimModels':
    'The digest file of the model of the row the same query reads under `internalRead(\'ingest\')`, for its declaration to the file service. An id to a service, nothing to a person.',
  'lib/documents/model-facts.ts#modelsRead|bimModels':
    'Whether the building of a file the listing or `getAccessibleDocument` read for this person is read. Document ids it already has, no fact.',
  'lib/cad/states/model-standing.ts#modelsRead|bimModels':
    "How far the building of a model's file is read, for files `maySee` or the listing read for this person a moment ago. Document ids it already has, a status and no fact.",
  'lib/documents/repository/shelf-reads.ts#modelRead|bimModels':
    'A correlated check on the rows the folder tally lets through `listingWhere`. It moves a file between two counts, no fact.',
  'lib/bim/model-bounds.ts#boundsState|bimModels':
    "Whether a model's element boxes are stored and which file holds its source, for the model of a document `placeMarkViews`, the BCF import or export read for this person, or the view backfill's sweep. A flag and a file id, no fact.",
  'lib/bim/extraction-repository.ts#startBimModel|bimModels':
    'Inside the extraction job: the files the earlier run of this document left, locked so the new run replaces them. File ids to the job, nothing to a person.',
  'lib/bim/extraction-repository.ts#completeBimModel|bimModels':
    'Inside the extraction job: the files the version read before this one left, locked so the finished run replaces them. File ids to the job, nothing to a person.',
  'lib/cad/states/state-sweep.ts#thinStates|documentVersions':
    'The sweep that thins old automatic versions of an open model: which are superseded and tied to nothing. Ids into a deletion, nothing to a person.',
  'lib/cad/states/issued-moments.ts#printedDays|documentVersions':
    'The same sweep: the days printed on the issued sheets of the project, so the state of the model from such a day is kept. Dates to a job, nothing to a person.',
  'lib/bim/extraction-repository.ts#modelSourceFile|bimModels':
    'The file that holds the source of a model `getAccessibleModel` read for this person, for its download. A file id, no fact.',
  'lib/files/kept-with-document.ts#blobsKeptWithDocument|bimModels':
    'The files the models of the document being deleted name, after its delete read it through its reader. File ids only.',
  'lib/bim/model-shape-store.ts#filesOfModel|bimModels':
    'The ids of the kept shape and the source of a model `getModelShapePart` read through its reader (`getAccessibleModel`, then `getAccessibleDocument`).',
  'lib/bim/model-picture-store.ts#pictureOfDocument|bimModels':
    'Whether the picture of a model is drawn, and its file, for a document `getDocumentThumbnail` or `streamDocumentImage` read through `getAccessibleDocument` first, or for the job that draws it. Ids and a flag, no fact.',
  'lib/bim/model-shape-store.ts#shapedElements|bimElements': 'Elements of the same model, read through its reader first.',
  'lib/bim/model-bounds.ts#elementBoxes|bimElements':
    'The boxes of the elements a new view names, on the model of a document the mark, import or export read for this person first (or the view backfill, a sweep). Numbers for a camera, no fact shown.',
  'lib/bim/model-bounds.ts#wholeModelBox|bimElements':
    'The box around every element of the same model, when none of the named elements has a shape. Numbers for a camera, no fact shown.',
  'lib/annotations/view-backfill.ts#cameraLessPage|bimModels':
    'Sweep: the model of each stored view without a camera, so the backfill frames it. Ids to a job, nothing to a person.',
  'lib/annotations/narrowing-backfill.ts#writeFloors|documentAnnotations':
    "Sweep: each document's highest Anmerkung number, kept as its floor before the narrowing removes any row, held documents too. Numbers to a table, nothing to a person.",
  'lib/annotations/narrowing-backfill.ts#numberAsAnmerkung|documentAnnotations':
    "Sweep: the highest Anmerkung number of the document whose discussed change row the narrowing keeps as an Anmerkung, held documents too, read to number that row. A number to the row, nothing to a person.",
  'lib/annotations/narrowing-backfill.ts#candidatePage|documentAnnotations':
    'Sweep: every change item and kept measurement the narrowing still moves, on held documents too, since each row moves where it already stands. Rows to a job, nothing to a person.',
  'lib/annotations/set-aside-repository.ts#listSetAsideFindings|documentAnnotations':
    'The findings set aside on a document the creation read through `getAccessibleDocument` (write) and on its earlier revisions the revision links resolved for the same reader; each earlier one is read again through `getAccessibleDocument` before its places are used.',
  'lib/inbound-mail/review-read-repository.ts#findThreadDocuments|documentVersions':
    'A correlated count beside the thread document the same query lets through `documentVisibleTo(SCREENED_ONLY)`. A number, no fact.',
  'lib/inbound-mail/review-read-repository.ts#findCandidateDocuments|documentVersions':
    'A correlated count beside the document the same query lets through `documentVisibleTo(SCREENED_ONLY)`. A number, no fact.',
  'lib/inbound-mail/receive-repository.ts#findScreenedRevisionCandidates|documentVersions':
    'The newest version time orders the documents the same query lets through `documentVisibleTo(SCREENED_ONLY)`. A timestamp, no fact.',
  'lib/annotation-photos/repository.ts#findPhotoWithItem|documentAnnotations':
    "Who an item's photo is shown to, on a sheet the reader passed first: `getAccessibleDocument` for the office, the guest link's one sheet for a guest.",
  'lib/review-meetings/repository.ts#versionNumberOf|documentVersions':
    'The number of the published version of a sheet the minutes draft read through `getAccessibleDocument` first. A number, no fact.',
  'lib/documents/sheet-revisions-repository.ts#listIssuedRevisions|documentVersions':
    "A sheet's revisions, after `getAccessibleDocument` read the sheet: the revisions list and one revision, and the older-file check before an upload replaces it.",
  'lib/documents/sheet-revisions-repository.ts#listIssuedRevisionStates|documentVersions':
    "Which of a sheet's revisions is current, for the status of a sheet `getAccessibleDocument` read first. Ids, numbers and states, no fact.",
  'lib/documents/sheet-revisions-repository.ts#listRevisionItems|documentAnnotations':
    "The items of a sheet the revisions list or one revision read through `getAccessibleDocument` first: ids, numbers and their open or closed times.",
  'lib/documents/version-repository/lookup.ts#listDocumentVersions|documentVersions':
    'The version list and the last refusers, after `getAccessibleDocument` / `findDocumentForSession` read the document.',
  'lib/documents/version-repository/lookup.ts#listVersionsToServe|documentVersions':
    "The agent's byte lookup, after `findReadableStoredFileById` / `onlyDocumentNamed` read the document behind `documentVisibleTo`.",
  'lib/pages/repository.ts#listUntimedAgentEdits|documentVersions':
    'Sweep: that no person asked for a review of the edit it is about to settle. Ids to `settlePage`, nothing to a person.',
  'lib/pages/repository.ts#findVersionByPersonBefore|documentVersions':
    'The version a person wrote before the agent did, of a page `requirePage` or `requirePageToWrite` read first.',
  'lib/documents/version-repository/lookup.ts#findDocumentVersion|documentVersions':
    'A version of a document the transition, the view or the content read loaded through its reader first.',
  'lib/documents/version-repository/review-queue.ts#listReviewQueue|documentVersions':
    "The review queue's own cursor reads the submission time of the version the previous page ended on; the page itself joins `documents` behind `documentVisibleTo`.",
  'lib/documents/version-repository/lookup.ts#findPreviousVersion|documentVersions':
    "The version before the one a transition just moved, of the document that transition read.",
  'lib/documents/version-repository/lookup.ts#findDocumentVersionInOrg|documentVersions':
    "`readVersionForService` reads the version's document through SCREENED_ONLY before it returns a byte.",
  'lib/documents/version-repository/lookup.ts#findPublishedVersion|documentVersions': 'The fork, after `getAccessibleDocument(…, "write")`.',
  'lib/documents/version-repository/lookup.ts#findOpenVersion|documentVersions':
    'The fork, the status read and the filing paths, each after reading the document (or writing it a moment ago).',
  'lib/documents/version-repository/lookup.ts#listDocumentVersionSummaries|documentVersions':
    'Annotates rows a listing already narrowed by its reader; ids in, never a project id.',
  'lib/documents/forget-repository.ts#listFileIdsOnlyOf|documentVersions':
    'The files the versions of the document being deleted name, after its delete read it through its reader. File ids only.',
  'lib/documents/version-repository/lookup.ts#nextVersionNumber|documentVersions': 'The key of an upload that is replacing this document. A number, no fact.',
  'lib/documents/version-repository/insert.ts#allocateVersionNumber|documentVersions': 'Inside the insert of a new version. A number, no fact.',
  'lib/projects/folder-derived-repository.ts#listReportsDerivedFrom|documentVersions':
    "The agent's own reports drawn from a purged folder (see SEES_EVERY_ROW): none of them is an upload.",

  'lib/bim/element-queries.ts#elementScope|bimModels':
    "The tenant half of every element query's WHERE, on a model id `getAccessibleModel` or `runBimQuery` already read.",
  'lib/bim/element-queries.ts#listBimElements|bimElements': 'Elements of a model read through its reader (`getAccessibleModel`, `resolveInternalModel`).',
  'lib/bim/element-queries.ts#findBimElement|bimElements': 'One element of a model read through its reader.',
  'lib/bim/element-queries.ts#findBimElementsByGlobalIds|bimElements': 'Elements of a model read through its reader.',
  'lib/bim/element-aggregation.ts#aggregateBimElements|bimElements': 'Counts over a model read through its reader.',
  'lib/bim/property-catalog.ts#listBimPropertyCatalog|bimModels': 'The tenant check of a model read through its reader.',
  'lib/bim/property-catalog.ts#listBimPropertyCatalog|bimElements': 'Property names of a model read through its reader.',
  'lib/bim/element-loading.ts#loadBimElementsForComparison|bimElements': 'Two revisions, each read through its reader first.',
  'lib/bim/rule-inputs-storage.ts#loadBimRuleInputs|bimModels': 'The rule projection of a model read through its reader.',
  'lib/bim/element-loading.ts#loadBimElementsForSchedule|bimElements': 'Elements of a model read through its reader.',
  'lib/bim/element-aggregation.ts#countBimElementsByType|bimElements': 'Counts over a model read through its reader.',

  'lib/assignments/repository.ts#listAssignmentsForResources|resourceAssignments':
    'Ids from `requireResourceAccess` (which reads a document through the sharing registry) or from a listing its reader narrowed.',

  'lib/annotations/repository.ts#listDocumentAnnotations|documentAnnotations':
    "The Anmerkungen of a document the service read through `getAccessibleDocument` first. The two ends of a carry it joins name another document's mark by id and number only, and the service shows them to a reader who may open that document (`linkedDocuments`).",
  'lib/annotations/repository.ts#listDocumentAnnotations|documentVersions':
    'The Fassung number each Anmerkung was set on, of that same document.',
  'lib/annotations/answer-annotation-repository.ts#findAnswerAnnotation|documentAnnotations':
    'The Anmerkung an answer was set as, on a document `answerAnnotationDraft` read through `getAccessibleDocument` first.',
  'lib/annotations/repository.ts#findDocumentAnnotation|documentAnnotations':
    'One Anmerkung of a document the service read through `getAccessibleDocument` first.',
  'lib/annotations/repository.ts#findDocumentAnnotation|documentVersions':
    'The Fassung number it was set on, of that same document.',
  'lib/annotations/repository.ts#listFindingSiblings|documentAnnotations':
    "The other marks of a finding's group (migration 0286), by id, number and page only; the service names one to a reader who may open its document (`linkedDocuments`, through `getAccessibleDocument`), and drops the rest.",
  'lib/annotations/repository.ts#numbersTakenIn|documentAnnotations':
    "The numbers and counts a document has taken, under its lock: for an insert or a carry (migration 0151) into a document the service read for writing first (`getAccessibleDocument`, a carry's replacing one found through `loadRevisionFacts` for the reader), and for the replaced document of a carry or a Fassung link, read for writing too, whose highest number becomes the replacing one's floor. Numbers, no fact.",
  'lib/annotations/repository.ts#topicKeptByCarry|documentAnnotations':
    "Inside the carry's transaction: whether the replacing document, which the service read for writing, already holds a mark under the carried BCF topic guid. An id, no fact.",
  'lib/annotations/passage-marks.ts#followPassages|documentAnnotations':
    'The marked words of a page `writePage` read for writing first (`requirePageToWrite`), to keep each mark on its sentence in the new text. Marks to an update, nothing to a person.',
  'lib/annotations/thread-reads.ts#listReplies|documentAnnotationReplies':
    'The threads of Anmerkungen just read from a document the service read first.',
  'lib/search/providers-repository.ts#replyMatch|documentAnnotationReplies':
    "A subquery correlated to the outer row's `document_annotations.id`; the outer query joins `documents` under the search reach (`reachWhere`).",
  'lib/annotations/repository.ts#insertAnnotationReply|documentAnnotationReplies':
    "The thread's count under the insert's lock, for an Anmerkung of a document the service read for writing.",
  'lib/drawing-reviews/comparisons-repository.ts#writtenFindings|documentAnnotations':
    'Which findings of a comparison already stand as items, keyed by the comparison of a document the revision-changes job read first. Indexes, no fact.',
  'lib/drawing-reviews/repository.ts#findReview|documentVersions':
    "The revision number of a review's round, of a document the service read through `getAccessibleDocument` / `requireWritableDocument`, or the annotation service read first.",
  'lib/drawing-reviews/repository.ts#listReviews|documentVersions':
    "Each round's revision number, of a document read the same way as for `findReview`.",
  'lib/drawing-reviews/repository.ts#insertNotes|documentAnnotations':
    "The change items among the ids a person notes, of a document `noteChanges` read through `getAccessibleDocument` first.",
  'lib/drawing-calibrations/repository.ts#setDrawingCalibration|drawingCalibrations':
    "The page's active calibrations, under the insert's lock, to supersede the same region or refuse an overlap, for a document `setCalibration` read through `getAccessibleDocument(…, 'write')` first.",

  'lib/changes/repository.ts#listTurnChangeRows|pilotiChanges':
    "The rows of one turn's answer, which `listTurnChanges` then narrows by `viewsFor`: a row whose document `listAnnotations` refuses is dropped.",
  'lib/changes/repository.ts#findAgentChange|pilotiChanges':
    "One row by id for `undoChange`, which reads its document through `listAnnotations` (`loadReadable`) before it plans or runs anything; a document the reader may not see is a 404.",
  'lib/langfuse/decision-score.ts#changeOriginMessage|pilotiChanges':
    "The answer message id of the turn that made a change, handed to Langfuse to find the trace. An id for a score, never a row for a person; the decision it scores was authorized by the caller.",
}

const ELEVATED_READERS: Record<string, { makes: string[]; why: string }> = {
  'lib/upload-screening/quarantine-reviewers.ts#shelfReaderFor': {
    makes: ['reviewer'],
    why: 'The one place a person becomes a reviewer of a shelf: after `mayReviewQuarantine` said so.',
  },
  'lib/documents/access.ts#findDocumentForSession': {
    makes: ['internal:quarantine-review'],
    why: 'Loads a row the member rule refused, to ask `mayReviewQuarantine`; returns it only on yes.',
  },
  'lib/upload-screening/review.ts#releaseQuarantinedDocument': {
    makes: ['internal:quarantine-review'],
    why: 'Loads the row to ask `mayReviewQuarantine`; a non-reviewer gets 404.',
  },
  'lib/pages/settle.ts#settlePage': {
    makes: ['internal:reloaded'],
    why: 'The scheduled sweep that makes a quiet page current: reloads the document of a row `listPagesToSettle` named, to publish its draft once the text passes the check (no person).',
  },
  'lib/pages/mentions.ts#onPageSettled': {
    makes: ['internal:reloaded'],
    why: 'The document of the version that just became current, to tell the people its text newly names; `mayOpenDocument` then keeps only those who may open it.',
  },
  'lib/upload-batches/settle.ts#onQuarantined': {
    makes: ['internal:audit'],
    why: "The reviewers' notification about a verdict the reconcile just wrote.",
  },
  'lib/bim/model-service.ts#getAccessibleModel': {
    makes: ['internal:resolve-document'],
    why: "Learns WHICH document a model id belongs to; `findDocumentForSession` then decides on that document.",
  },
  'lib/bim/model-picture-store.ts#runModelPictureJob': {
    makes: ['internal:ingest'],
    why: 'The job that draws a model draws it beside the reading of its file, held or not; `getDocumentThumbnail` serves the picture only once the document passed screening.',
  },
  'lib/annotations/bcf-export.ts#exportAnnotationsBcf': {
    makes: ['internal:reloaded'],
    why: 'The model of the document `getAccessibleDocument` just read for this reader, to name its IfcProject in the BCF file.',
  },
  'lib/annotations/bcf-import.ts#importAnnotationsBcf': {
    makes: ['internal:reloaded'],
    why: 'The model of the document `requireWritableDocument` just read for this writer, to match the file to its elements.',
  },
  'lib/annotations/viewpoint-carry.ts#readyModelOf': {
    makes: ['internal:reloaded'],
    why: "The model of the carry's target, which `requireWritableDocument` or the carry's own read authorized a moment ago.",
  },
  'lib/annotations/view-place.ts#placeMarkViews': {
    makes: ['internal:reloaded'],
    why: 'Whether a document this request already read for the writer is a building model, and which of its elements a new mark names.',
  },
  'lib/bim/model-service.ts#getModelForDocument': {
    makes: ['internal:reloaded'],
    why: 'The model of a document this request just loaded through `findDocumentForSession`.',
  },
  'lib/drawing-calibrations/page-read.ts#activeCalibrationsOfPage': {
    makes: ['internal:reloaded'],
    why: "The measuring tool's read of a page's active calibrations: `GET /api/internal/document-file` resolved the document under the turn's signed scope a moment ago and passes its id and version.",
  },
  'lib/drawing-symbol-sorting/page-read.ts#symbolSortingOfPage': {
    makes: ['internal:reloaded'],
    why: "The counting tool's read of a page's stored symbol sorting: `GET /api/internal/document-file` resolved the document under the turn's signed scope a moment ago and passes its id and version.",
  },
  'lib/bim/query.ts#runBimQuery': {
    makes: ['internal:reloaded'],
    why: 'Models (and a comparison base) whose caller resolved them through a reader a moment ago.',
  },
  'lib/cad/states/model-document.ts#documentOf': {
    makes: ['internal:identity'],
    why: 'Whether the document of a model still exists and in which folder, so its next version goes there. A person’s list shows it only behind their own reader.',
  },
  'lib/cad/states/model-standing.ts#withStandings': {
    makes: ['internal:reloaded'],
    why: "Which version of a model's file the answers read, for files `maySee` or the listing resolved for this person a moment ago.",
  },
  'lib/cad/states/state-views.ts#compareWithState': {
    makes: ['internal:identity'],
    why: 'Which version is current of a document whose caller resolved it through a reader a moment ago. An id, compared and dropped.',
  },
  'lib/document-roles/repository.ts#findBindingsForRole': {
    makes: ['internal:identity'],
    why: "Whether a role is taken, which the unique index answers over every row; returns no held document's facts.",
  },
  'lib/conversations/restricted-egress.ts#requirePlanDocumentsOpen': {
    makes: ['internal:identity'],
    why: "Whether a run's Unterlagen name a file in a restricted folder: every row by that name, held ones included, and only ever a refusal.",
  },
  'lib/documents/repository/lookup-by-ref.ts#findDocumentAuthoredByRef': {
    makes: ['internal:identity'],
    why: "Idempotency of the agent's filing by its run reference, which a unique index answers over every row.",
  },
  'lib/inbound-mail/review-read-repository.ts#findDocumentIdByStoredName': {
    makes: ['internal:identity'],
    why: 'Whether a held mail’s part would be filed under a name the project already has: identity, over every row (ADR-0137, C2 `name_taken`). The id never leaves the service.',
  },
  'lib/documents/repository/lookup-by-ref.ts#findLiveDocumentByFilename': {
    makes: ['internal:identity'],
    why: 'The name probe of an upload, a move and a rename into one folder; a held row of another person answers as taken (`assertMayReplaceHeld`).',
  },
  'lib/documents/shelf-upload.ts#destinationFor': {
    makes: ['internal:identity'],
    why: 'The document an upload names by id as the one it replaces, which its caller has already opened to write or found as the holder of a name; a held row of another person answers as taken (`assertMayReplaceHeld`).',
  },
  'lib/documents/repository/lookup-by-ref.ts#findTakenDocumentNameKeys': {
    makes: ['internal:identity'],
    why: 'Which numbered names a folder already holds, so „Beide behalten“ picks a free one: the unique index answers over every row, held ones included. Names only, into a suggestion.',
  },
  'lib/documents/repository/storage.ts#documentExistsInCollection': {
    makes: ['internal:ingest'],
    why: 'The pipeline asks whether the file it just indexed still exists (service token, no person).',
  },
  'lib/documents/repository/storage.ts#listDocumentIdsInCollection': {
    makes: ['internal:identity'],
    why: 'The backend maps the names its index and metadata stored to document ids, over every row that can own chunks, held ones included (service token, no person). Ids, names and folders into a re-key, nothing to a person.',
  },
  'lib/permits/repository.ts#findPermitDocument': {
    makes: ['internal:ingest'],
    why: "The permit writer resolves the document the ingest just read (service token, no person); the search serves its record only through SCREENED_ONLY.",
  },
  'lib/sheets/repository.ts#findMappableDocument': {
    makes: ['internal:ingest'],
    why: "The page-map writer checks the document the ingest just read is a project document of that collection (service token, no person); the sheet index serves its rows only under the reader's own predicate.",
  },
  'lib/documents/model-extraction-job.ts#runBimExtractJob': { makes: ['internal:ingest'], why: 'The model job reads the row whose IFC it extracts (no person).' },
  'lib/files/reading-settled.ts#runReadingSettled': {
    makes: ['internal:ingest'],
    why: 'The reading_settled job reads the row the file service told read, to store its facets, page map and permit record only while it is still completed (no person).',
  },
  'lib/documents/revision-service.ts#linkChosenRevision': {
    makes: ['internal:ingest'],
    why: 'After the file service told the newer document read, the reading_settled job links the Fassung its uploader chose; the older row is checked as passed screening before the link is made (no person).',
  },
  'lib/documents/revision-service.ts#stillChosen': {
    makes: ['internal:ingest'],
    why: "Before each try of that link, the first too, the job reads the newer row again for its uploader's choice, so a „Nein“ or a link a person gave meanwhile is neither overridden nor joined by a second one. The choice only, to the job (no person).",
  },
  'lib/documents/repository/ingest-state.ts#findIngestAnnouncementFacts': {
    makes: ['internal:ingest'],
    why: 'Analytics: the attempt count and upload batch of rows the file service just settled, for `document_ingest_finished`. Ids and numbers into an event, nothing to a person.',
  },
  'lib/documents/repository/ingest-state.ts#listDeclarableDocuments': {
    makes: ['internal:ingest'],
    why: 'The declaration to the file service reads every row it declares, quarantined ones included, to say how each is screened. Facts to a service, nothing to a person.',
  },
  'lib/documents/repository/ingest-state.ts#listStuckExtractions': {
    makes: ['internal:ingest'],
    why: 'Sweep: model extractions whose job was lost or never started, held by definition while they run. Ids to a job, nothing to a person.',
  },
  'lib/documents/repository/ingest-state.ts#listUnsettledDocuments': {
    makes: ['internal:ingest'],
    why: 'Sweep: rows still in flight are asked of the file service again, held by definition. Rows to a worker, nothing to a person.',
  },
  'lib/documents/repository/ingest-state.ts#organizationsOfDocuments': {
    makes: ['internal:ingest'],
    why: 'The file service push and the operator’s read again name documents, not organizations: which organization each belongs to, so each is reconciled or declared in its own. Ids only.',
  },
  'lib/documents/repository/reconcile.ts#rememberReading': {
    makes: ['internal:ingest'],
    why: 'A listing keeps on a completed row the reading the file service just told for the revision the row already holds, so later listings need not ask (no person).',
  },
  'lib/documents/repository/reconcile.ts#applyFilesState': {
    makes: ['internal:ingest'],
    why: 'Writes the state the file service reports onto its row, held ones included, under a row lock and the revision guard. Nothing to a person.',
  },
  'lib/documents/reindex.ts#runReindexSlice': {
    makes: ['internal:ingest'],
    why: 'A reindex declares every row of the project again; it skips a quarantined row and one still in flight.',
  },
  'lib/documents/lifecycle.ts#recordUploadedVersion': {
    makes: ['internal:just-written'],
    why: 'Reads back the row the upload wrote a moment ago, to record its version.',
  },
  'lib/documents/version-creation.ts#recordUploadedVersionOrForget': {
    makes: ['internal:just-written'],
    why: 'Reads back the row the upload wrote a moment ago, to record its version.',
  },
  'lib/documents/agent-document.ts#recordGeneratedDraft': {
    makes: ['internal:just-written'],
    why: "Reads back the agent's own document or file it just filed, to record its draft version.",
  },
  'lib/tasks/service.ts#fileResultFor': {
    makes: ['internal:just-written'],
    why: "Reads back the task result it just filed as the agent's document.",
  },
}

const COMPOSING_HELPERS: Record<string, string> = {
  'lib/search/document-repository.ts#reachWhere':
    "The search reach's documents predicate (ADR-0136): every search provider joins `documents` under it, and it ANDs `documentVisibleTo(reachReader(reach))`.",
  'lib/search/document-repository.ts#documentSearchWhere':
    "The document search's whole WHERE (ADR-0136): `reachWhere` and the filters; annotations narrow through their document with it, so they inherit the same `documentVisibleTo`.",
  'lib/documents/repository/list.ts#listingWhere':
    "The documents listing's WHERE: every shelf read of the repository (the level, the summary, the failed tally, the filename lookup) ANDs it, and it ANDs `documentVisibleTo(reader)`.",
}

function resolveImport(from: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return `${specifier.slice(2)}.ts`
  if (specifier.startsWith('.')) return `${posix.join(posix.dirname(from), specifier)}.ts`
  return null
}

function importedComposers(tree: ts.SourceFile, path: string): Set<string> {
  const found = new Set<string>()
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const bindings = statement.importClause?.namedBindings
    const target = resolveImport(path, statement.moduleSpecifier.text)
    if (!bindings || !ts.isNamedImports(bindings) || !target) continue
    for (const element of bindings.elements) {
      if (`${target}#${(element.propertyName ?? element.name).text}` in COMPOSING_HELPERS) found.add(element.name.text)
    }
  }
  return found
}

function sourceFiles(dir?: string, found: string[] = []): string[] {
  if (!dir) return SOURCE_DIRS.flatMap((root) => sourceFiles(join(process.cwd(), root)))
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'mocks' || entry.name === 'test-utils') continue
      sourceFiles(full, found)
    } else if (/\.tsx?$/.test(entry.name) && !/\.(spec|test|fixtures?)\.tsx?$/.test(entry.name)) {
      found.push(full)
    }
  }
  return found
}

const GUARDED_TABLES: Record<string, string> = {
  documents: 'documents',
  documentVersions: 'document_versions',
  documentRoles: 'document_roles',
  bimModels: 'bim_models',
  bimElements: 'bim_elements',
  bimCheckConfirmations: 'bim_check_confirmations',
  resourceAssignments: 'resource_assignments',
  permitRecords: 'permit_records',
  permitRequirements: 'permit_requirements',
  documentAnnotations: 'document_annotations',
  documentAnnotationReplies: 'document_annotation_replies',
  pilotiChanges: 'agent_changes',
  // The scale a person set for a region of a page of one version (migration 0236): a document fact.
  drawingCalibrations: 'drawing_calibrations',
  // The agent's sorting of a page's symbols into the kinds it names, per version (migration 0296): document facts.
  drawingSymbolKinds: 'drawing_symbol_kinds',
  drawingSymbolGroups: 'drawing_symbol_groups',
  drawingSymbolGroupKinds: 'drawing_symbol_group_kinds',
  documentRoomPages: 'document_room_pages',
  documentRooms: 'document_rooms',
  documentRoomCorrections: 'document_room_corrections',
}

function documentRelations(): Set<string> {
  const names = new Set<string>()
  const dir = srcPath('lib/db/schema')
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts') || /\.(spec|fixtures?)\.ts$/.test(file)) continue
    const tree = ts.createSourceFile(file, readFileSync(join(dir, file), 'utf8'), ts.ScriptTarget.Latest, true)
    const visit = (node: ts.Node) => {
      if (
        ts.isPropertyAssignment(node) &&
        ts.isCallExpression(node.initializer) &&
        ts.isIdentifier(node.initializer.expression) &&
        ['one', 'many'].includes(node.initializer.expression.text) &&
        node.initializer.arguments[0]?.getText() === 'documents'
      ) {
        names.add(node.name.getText())
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  return names
}
const DOCUMENT_RELATIONS = documentRelations()

const JOIN_METHODS = new Set(['from', 'innerJoin', 'leftJoin', 'rightJoin', 'fullJoin'])

function rawReadOf(text: string, interpolated: ReadonlySet<string>): string | null {
  for (const [exported, sqlName] of Object.entries(GUARDED_TABLES)) {
    const name = new RegExp(`\\b(from|join)\\s+(("?public"?\\.)?"?${sqlName}"?\\b)`, 'i')
    if (name.test(text)) return exported
  }
  const slot = /\b(from|join)\s+\$\{\s*([\w.]+)\s*\}/gi
  for (const match of text.matchAll(slot)) {
    const local = match[2].split('.').pop() ?? ''
    if (interpolated.has(match[2]) || local in GUARDED_TABLES) {
      return interpolated.has(match[2]) ? 'documents' : local
    }
  }
  return null
}

interface Bindings {
  tables: Map<string, string>
  namespaces: Set<string>
}

function schemaBindings(tree: ts.SourceFile): Bindings {
  const tables = new Map<string, string>()
  const namespaces = new Set<string>()
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (!statement.moduleSpecifier.text.startsWith('@/lib/db/schema')) continue
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly || !clause.namedBindings) continue
    if (ts.isNamespaceImport(clause.namedBindings)) {
      namespaces.add(clause.namedBindings.name.text)
      continue
    }
    for (const element of clause.namedBindings.elements) {
      const exported = (element.propertyName ?? element.name).text
      if (!element.isTypeOnly && exported in GUARDED_TABLES) tables.set(element.name.text, exported)
    }
  }
  return { tables, namespaces }
}

function tableOf(expression: ts.Expression | undefined, bindings: Bindings): string | null {
  if (!expression) return null
  if (ts.isIdentifier(expression)) return bindings.tables.get(expression.text) ?? null
  if (
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    bindings.namespaces.has(expression.expression.text) &&
    expression.name.text in GUARDED_TABLES
  ) {
    return expression.name.text
  }
  return null
}

function readOf(node: ts.Node, bindings: Bindings): string | null {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    if (JOIN_METHODS.has(node.expression.name.text)) {
      const table = tableOf(node.arguments[0], bindings)
      if (table) return table
    }
    if (node.expression.getText() === 'sql.raw' && node.arguments[0]) {
      const table = rawReadOf(node.arguments[0].getText(), new Set())
      if (table) return table
    }
  }
  if (ts.isPropertyAccessExpression(node) && node.name.text in GUARDED_TABLES && /\.query$/.test(node.expression.getText())) {
    return node.name.text
  }
  if (
    ts.isPropertyAssignment(node) &&
    node.name.getText() === 'with' &&
    ts.isObjectLiteralExpression(node.initializer) &&
    node.initializer.properties.some((property) => property.name && DOCUMENT_RELATIONS.has(property.name.getText()))
  ) {
    return 'documents'
  }
  if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'sql') {
    return rawReadOf(node.template.getText(), new Set([...bindings.tables.keys()].filter((name) => bindings.tables.get(name) === 'documents')))
  }
  return null
}

function enclosingFunction(node: ts.Node): string {
  const fn = enclosingFunctionNode(node)
  return fn ? functionName(fn) : '<module>'
}

type FunctionNode = ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression

function functionName(fn: FunctionNode): string {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name) return fn.name.getText()
  const owner = fn.parent
  if (owner && (ts.isVariableDeclaration(owner) || ts.isPropertyAssignment(owner))) return owner.name.getText()
  return '<anonymous>'
}

function enclosingFunctionNode(node: ts.Node): FunctionNode | null {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
    if (
      (ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current) || ts.isArrowFunction(current) || ts.isFunctionExpression(current)) &&
      functionName(current) !== '<anonymous>'
    ) {
      return current
    }
  }
  return null
}

function queryOf(site: ts.Node): ts.Node {
  let node: ts.Node = site
  if (ts.isPropertyAssignment(site)) {
    for (let current: ts.Node | undefined = site.parent; current; current = current.parent) {
      if (ts.isCallExpression(current)) {
        node = current
        break
      }
    }
  }
  if (ts.isTaggedTemplateExpression(site)) return site
  for (;;) {
    const parent: ts.Node | undefined = node.parent
    if (!parent) return node
    const chained =
      (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
      (ts.isCallExpression(parent) && parent.expression === node) ||
      ts.isNonNullExpression(parent) ||
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent)
    if (!chained) return node
    node = parent
  }
}

interface DocumentsRead {
  key: string
  table: string
  composes: boolean
}

const MAY_READ_A_TABLE = /@\/lib\/db\/schema|\bsql\b|\.query\b|\bwith\s*(?::|\/[*/])/
const MAY_MAKE_A_READER = /internalRead|REVIEWER_READER|(['"])(?:internal|reviewer)\1/

function documentsReads(source: string, path: string): DocumentsRead[] {
  if (!MAY_READ_A_TABLE.test(asWrittenAndAsRead(source))) return []
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const bindings = schemaBindings(tree)
  const composers = importedComposers(tree, path)

  const definitions = new Map<string, ts.Node[]>()
  const define = (name: string, body: ts.Node) => definitions.set(name, [...(definitions.get(name) ?? []), body])
  const sites: ts.Node[] = []
  const tables = new Map<ts.Node, string>()
  const visit = (node: ts.Node) => {
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name && node.body) {
      define(node.name.getText(), node.body)
    }
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
      define(node.name.text, node.initializer)
    }
    const table = readOf(node, bindings)
    if (table) {
      sites.push(node)
      tables.set(node, table)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)

  const composesIn = (expression: ts.Node, seen: Set<string>): boolean => {
    let found = false
    const walk = (node: ts.Node) => {
      if (found) return
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === PREDICATE || composers.has(node.expression.text))
      ) {
        found = true
        return
      }
      const memberName =
        (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) ||
        (ts.isPropertyAssignment(node.parent) && node.parent.name === node)
      if (ts.isIdentifier(node) && !memberName && !seen.has(node.text) && definitions.has(node.text)) {
        seen.add(node.text)
        if (definitions.get(node.text)!.some((definition) => composesIn(definition, seen))) {
          found = true
          return
        }
      }
      ts.forEachChild(node, walk)
    }
    walk(expression)
    return found
  }

  const usesOfHeldQuery = (query: ts.Node): ts.Node[] => {
    const holder = query.parent
    if (!holder || !ts.isVariableDeclaration(holder) || !ts.isIdentifier(holder.name)) return []
    const fn = enclosingFunctionNode(query)
    const name = holder.name.text
    const uses: ts.Node[] = []
    const walk = (node: ts.Node) => {
      if (ts.isIdentifier(node) && node.text === name && node !== holder.name) uses.push(queryOf(node))
      ts.forEachChild(node, walk)
    }
    if (fn?.body) walk(fn.body)
    return uses
  }

  const byKey = new Map<string, DocumentsRead>()
  for (const site of sites) {
    const query = queryOf(site)
    const composes = [query, ...usesOfHeldQuery(query)].some((part) => composesIn(part, new Set()))
    const key = `${path}#${enclosingFunction(site)}`
    const table = tables.get(site)!
    const known = byKey.get(`${key}|${table}`)
    byKey.set(`${key}|${table}`, { key, table, composes: composes && (known?.composes ?? true) })
  }
  return [...byKey.values()]
}

function elevatedReaders(source: string, path: string): Array<{ key: string; makes: string }> {
  if (!MAY_MAKE_A_READER.test(asWrittenAndAsRead(source))) return []
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: Array<{ key: string; makes: string }> = []
  const visit = (node: ts.Node) => {
    const at = () => `${path}#${enclosingFunction(node)}`
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'internalRead') {
      const [why] = node.arguments
      found.push({ key: at(), makes: why && ts.isStringLiteral(why) ? `internal:${why.text}` : 'internal:<not a literal>' })
    }
    if (ts.isIdentifier(node) && node.text === 'REVIEWER_READER' && !ts.isImportSpecifier(node.parent) && !ts.isExportSpecifier(node.parent)) {
      found.push({ key: at(), makes: 'reviewer' })
    }
    if (ts.isObjectLiteralExpression(node)) {
      const kind = node.properties.find(
        (property): property is ts.PropertyAssignment =>
          ts.isPropertyAssignment(property) && property.name.getText() === 'kind' && ts.isStringLiteral(property.initializer)
      )
      const literal = kind && (kind.initializer as ts.StringLiteral).text
      if (literal === 'internal' || literal === 'reviewer') found.push({ key: at(), makes: `literal:${literal}` })
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

describe('every read of documents states its reader (ADR-0086)', () => {
  const files = sourceFiles().map((file) => ({ path: srcKey(file), source: readFileSync(file, 'utf8') }))
  const reads = files.flatMap(({ path, source }) => documentsReads(source, path))
  const documentReads = reads.filter((read) => read.table === 'documents')
  const factReads = reads.filter((read) => read.table !== 'documents')

  it('composes documentVisibleTo, or is listed with the reason it sees every row', () => {
    const offenders = documentReads.filter((read) => !read.composes && !(read.key in SEES_EVERY_ROW)).map((read) => read.key)
    expect(
      offenders,
      'A query over `documents` that does not compose `documentVisibleTo(reader)`. Take a ' +
        '`DocumentReader` and AND the predicate into THAT query\'s WHERE; only a query that must see ' +
        'held rows (a sweep, a quota sum, an orphan check) belongs in SEES_EVERY_ROW, with why.'
    ).toEqual([])
  })

  it("reads a document's facts from another table only behind the predicate, or keyed by a document already read", () => {
    const offenders = factReads
      .filter((read) => !read.composes && !(`${read.key}|${read.table}` in KEYED_BY_A_READ_DOCUMENT))
      .map((read) => `${read.key}|${read.table}`)
    expect(
      offenders,
      'A query over a table that carries a document\'s facts (versions, roles, IFC models and ' +
        'elements, check confirmations, assignments) that neither joins `documents` behind ' +
        '`documentVisibleTo(reader)` nor is listed in KEYED_BY_A_READ_DOCUMENT with the read ' +
        'that authorized the document it is keyed by.'
    ).toEqual([])
  })

  it('lists no query that no longer exists, or that now composes the predicate', () => {
    const uncomposed = new Set(reads.filter((read) => !read.composes).map((read) => read.key))
    const uncomposedFacts = new Set(factReads.filter((read) => !read.composes).map((read) => `${read.key}|${read.table}`))
    expect(Object.keys(SEES_EVERY_ROW).filter((key) => !uncomposed.has(key))).toEqual([])
    expect(Object.keys(KEYED_BY_A_READ_DOCUMENT).filter((key) => !uncomposedFacts.has(key))).toEqual([])
  })

  it('names in COMPOSING_HELPERS only helpers that compose the predicate in their own module', () => {
    const offenders = Object.keys(COMPOSING_HELPERS).filter((key) => {
      const [path, name] = key.split('#')
      const file = files.find((candidate) => candidate.path === path)
      if (!file) return true
      const probe = `${file.source}\nexport function __composingProbe(r) { return db.select().from(documents).where(${name}(r)) }\n`
      const read = documentsReads(probe, path).find((entry) => entry.key === `${path}#__composingProbe`)
      return read?.composes !== true
    })
    expect(offenders, 'A COMPOSING_HELPERS entry whose function is gone or no longer composes `documentVisibleTo`.').toEqual([])
  })

  it('makes a reader that sees held rows only where ELEVATED_READERS says why', () => {
    const made = new Map<string, Set<string>>()
    for (const { path, source } of files) {
      if (path === 'lib/documents/document-reader.ts') continue
      for (const { key, makes } of elevatedReaders(source, path)) made.set(key, new Set([...(made.get(key) ?? []), makes]))
    }
    const actual = Object.fromEntries([...made].map(([key, kinds]) => [key, [...kinds].sort().join(',')]).sort())
    const expected = Object.fromEntries(
      Object.entries(ELEVATED_READERS).map(([key, entry]) => [key, [...entry.makes].sort().join(',')]).sort()
    )
    expect(
      actual,
      'A reader that sees held rows (`internalRead(why)`, `REVIEWER_READER`, or the object ' +
        'literal for either) made where ELEVATED_READERS does not list it, or with another ' +
        'reason. A person-facing path takes its reader from `shelfReaderFor` or `memberReader`.'
    ).toEqual(expected)
  })

  it('finds the reads it guards (the scan is not vacuous)', () => {
    expect(documentReads.length).toBeGreaterThan(40)
    expect(documentReads.map((read) => read.key)).toContain('lib/documents/repository/lookup.ts#findDocumentInOrg')
    expect(factReads.map((read) => read.table)).toEqual(
      expect.arrayContaining([
        'documentVersions',
        'bimModels',
        'bimElements',
        'bimCheckConfirmations',
        'resourceAssignments',
        'permitRequirements',
        'documentAnnotations',
        'pilotiChanges',
      ])
    )
    expect(DOCUMENT_RELATIONS).toEqual(new Set(['documents', 'document']))
  })

  describe('the guard itself', () => {
    const header = "import { documents, bimModels } from '@/lib/db/schema'\nimport { sql } from 'drizzle-orm'\n"
    const check = (body: string, prelude = header) =>
      documentsReads(prelude + body, 'probe.ts').filter((read) => read.table === 'documents')

    it.each([
      ['a select', 'export function f() { return db.select().from(documents) }'],
      ['an inner join', 'export function f() { return db.select().from(bimModels).innerJoin(documents, on) }'],
      ['a left join', 'export const f = () => db.select().from(x).leftJoin(documents, on)'],
      ['raw SQL', 'export function f() { return sql`SELECT 1 FROM documents d WHERE d.id = ${id}` }'],
      ['raw SQL on the schema-qualified name', 'export function f() { return sql`SELECT 1 FROM public.documents d` }'],
      ['raw SQL quoted and qualified', 'export function f() { return sql`SELECT 1 FROM "public"."documents" d` }'],
      ['raw SQL with the table interpolated', 'export function f() { return sql`SELECT 1 FROM ${documents} WHERE true` }'],
      ['sql.raw, which is not a tagged template', "export function f() { return db.execute(sql.raw('SELECT id FROM documents')) }"],
      ['the relational API', 'export function f() { return db.query.documents.findMany() }'],
      ['an include from another table', 'export function f() { return db.query.bimModels.findMany({ with: { document: true } }) }'],
    ])('flags %s that does not compose the predicate', (_label, body) => {
      expect(check(body)).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: false }])
    })

    it('flags the table imported under another name, or through the schema namespace', () => {
      const aliased = "import { documents as docs } from '@/lib/db/schema'\n"
      expect(check('export function f() { return db.select().from(docs) }', aliased)).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: false },
      ])
      const namespace = "import * as schema from '@/lib/db/schema'\n"
      expect(check('export function f() { return db.select().from(schema.documents) }', namespace)).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: false },
      ])
    })

    it('asks each query, not its function: a predicate on one query does not cover the next', () => {
      const body =
        'export async function f(r) {\n' +
        '  const mine = await db.select().from(documents).where(documentVisibleTo(r))\n' +
        '  const all = await db.select().from(documents)\n' +
        '  return [mine, all]\n' +
        '}'
      expect(check(body)).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: false }])
    })

    it('accepts a query that composes the predicate', () => {
      expect(check('export function f(r) { return db.select().from(documents).where(documentVisibleTo(r)) }')).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: true },
      ])
    })

    it('does not take a `.where(…)` call for a reference to a composing `where` binding elsewhere in the module', () => {
      const body =
        'export function f(r) { const where = and(x, documentVisibleTo(r)); return db.select().from(documents).where(where) }\n' +
        'export function g() { return db.select().from(documents).where(eq(documents.id, id)) }'
      expect(check(body)).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: true },
        { key: 'probe.ts#g', table: 'documents', composes: false },
      ])
    })

    it('accepts an imported helper listed in COMPOSING_HELPERS, and only that one', () => {
      const prelude = header + "import { reachWhere, other } from '@/lib/search/document-repository'\n"
      expect(check('export function f(r) { return db.select().from(documents).where(reachWhere(r)) }', prelude)).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: true },
      ])
      expect(check('export function f(r) { return db.select().from(documents).where(other(r)) }', prelude)).toEqual([
        { key: 'probe.ts#f', table: 'documents', composes: false },
      ])
    })

    it('accepts a predicate held in a local, or in a same-module helper, transitively', () => {
      const local = 'export function f(r) { const where = and(x, documentVisibleTo(r)); return db.select().from(documents).where(where) }'
      expect(check(local)).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: true }])
      const helper =
        'function inner(r) { return and(x, documentVisibleTo(r)) }\n' +
        'function where(r) { return inner(r) }\n' +
        'export function f(r) { return db.select().from(documents).where(where(r)) }'
      expect(check(helper)).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: true }])
    })

    it('accepts a query held in a variable and narrowed where it is used', () => {
      const body =
        'export function f(r) { const q = db.select().from(documents).$dynamic(); return q.where(documentVisibleTo(r)) }'
      expect(check(body)).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: true }])
    })

    it('does not flag an update, a delete, or another table', () => {
      const body =
        'export function f() { db.update(documents).set({}); db.delete(documents); return db.select().from(projects) }'
      expect(check(body)).toEqual([])
    })

    it('does not take a local array called documents for the table', () => {
      const source = "import { projects } from '@/lib/db/schema'\nexport function f(documents) { return documents.from(documents) }"
      expect(documentsReads(source, 'probe.ts')).toEqual([])
    })

    it.each([
      ['an include', 'export function f() { return { with: { document: true } } }'],
      ['an include with a comment before its colon', 'export function f() { return { with /* the file */: { document: true } } }'],
      ['raw SQL', 'export function f() { return sql`SELECT id FROM documents` }'],
    ])('flags %s in a file that imports no table', (_what, source) => {
      expect(documentsReads(source, 'probe.ts')).toEqual([{ key: 'probe.ts#f', table: 'documents', composes: false }])
    })

    it.each([
      ["{ kind: 'reviewer' }", 'literal:reviewer'],
      [String.raw`{ kind: 'review\u0065r' }`, 'literal:reviewer'],
      ['{ kind: "internal" }', 'literal:internal'],
    ])('finds the one reader %s in a file that names no other', (reader, makes) => {
      expect(elevatedReaders(`export function f() { return list(${reader}) }`, 'probe.ts')).toEqual([{ key: 'probe.ts#f', makes }])
    })

    it('finds a reader that sees held rows wherever it is made', () => {
      const source =
        "export function f() { return list(internalRead('identity')) }\n" +
        'export function g() { return list(REVIEWER_READER) }\n' +
        "export function h() { return list({ kind: 'internal', why: 'audit' }) }"
      expect(elevatedReaders(source, 'probe.ts')).toEqual([
        { key: 'probe.ts#f', makes: 'internal:identity' },
        { key: 'probe.ts#g', makes: 'reviewer' },
        { key: 'probe.ts#h', makes: 'literal:internal' },
      ])
    })
  })
})
