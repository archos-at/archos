import { createAnnotationBatchRequestSchema } from '@/lib/annotations/batch-wire'
import { quarantineDecisionsSchema } from '@/lib/upload-screening/decisions-wire'
import { z } from 'zod'
import {
  createAnnotationRequestSchema,
  createReplyRequestSchema,
  documentThreadRequestSchema,
  agentUpdateAnnotationRequestSchema,
  updateReplyRequestSchema,
} from '@/lib/annotations/types'
import { revisionLinkSchema } from '@/lib/documents/document-wire'
import {
  agentApproveRequestSchema,
  agentRefuseRequestSchema,
  reviewQueueQuerySchema,
  forkDraftRequestSchema,
  replaceContentRequestSchema,
  submitRequestSchema,
} from '@/lib/documents/lifecycle-types'
import { revisionCandidatesRequestSchema } from '@/lib/documents/name-probe-types'
import { revisionCompareBodySchema } from '@/lib/documents/revision-compare-types'
import {
  ANNOTATION_EXPORT_FORMATS,
  ANNOTATION_EXPORT_REVISIONS,
  ANNOTATION_EXPORT_SCOPES,
} from '@/lib/annotations/export-request'
import { projectProtocolQuerySchema } from '@/lib/annotations/project-types'
import { annotationRecheckBodySchema } from '@/lib/annotations/recheck-wire'
import { setAsideRequestSchema } from '@/lib/annotations/set-aside-wire'
import type { AgentOperation } from '../operation'
import { uploadBodySchemaWith } from '../upload-wire'
import { PRODUCT_NAME } from '@/lib/brand'
import { listCalibrationsQuerySchema } from '@/lib/drawing-calibrations/list-wire'
import { setCalibrationRequestSchema } from '@/lib/drawing-calibrations/wire'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { keepRoomsRequestSchema, measureRequestSchema } from '@/lib/drawing-tape/wire'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })

const versionParams = documentParams.extend({
  versionId: z.string().describe('The version id, from document-version-get `view: list`.'),
})

const calibrationParams = documentParams.extend({
  calibrationId: z.string().describe('The calibration id, from document-read `how: calibrations`.'),
})

const annotationParams = documentParams.extend({
  annotationId: z.string().describe('The issue (annotation) id, from issue-get.'),
})

const replyParams = annotationParams.extend({
  replyId: z.string().describe('The reply id, from the annotation’s `replies` in issue-get `view: one`.'),
})

const versionDiffQuery = z.object({
  from: z.string().describe('The version id to compare from, from document-version-get `view: list`.'),
  to: z.string().describe('The version id to compare to, from document-version-get `view: list`.'),
})

export const reviewOperations = [
  {
    name: 'document-review-list',
    domain: 'review',
    summary: 'List what waits for the person’s review, across projects',
    description:
      'Versions in review waiting for the person’s decision (`role: reviewer`, default) or sent by them (`submitter`), newest first, ' +
      'across projects. `documentId` and `versionId` feed document-version-get and the decisions of document-version-decide.',
    method: 'GET',
    path: '/api/review/queue',
    query: reviewQueueQuerySchema,
    spansProjects: 'unlessScoped',
    load: () => import('@/app/api/review/queue/route'),
  },
  {
    name: 'document-version-list',
    domain: 'review',
    summary: 'List a document’s versions',
    description:
      'Every version of a document with its lifecycle state, author and content hash. Start here for a `versionId`.',
    method: 'GET',
    path: '/api/documents/[id]/versions',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/versions/route'),
  },
  {
    name: 'document-version-fork',
    domain: 'review',
    summary: 'Start a new draft from the published version',
    description:
      'Forks a draft of the published version with its `contentHash`, for text edits. A 409 names the open draft. ' +
      'Next: `act: edit`; discard a fork you abandon.',
    method: 'POST',
    path: '/api/documents/[id]/versions',
    params: documentParams,
    body: forkDraftRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/route'),
  },
  {
    name: 'document-version-state-get',
    domain: 'review',
    summary: 'Read one version’s state',
    description:
      'One version of a document: lifecycle state, author, reviewers, decisions and `contentHash` (the `ifMatch` value for edits and decisions).',
    method: 'GET',
    path: '/api/documents/[id]/versions/[versionId]',
    params: versionParams,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/route'),
  },
  {
    name: 'document-version-content-get',
    domain: 'review',
    summary: 'Read the text of a version',
    description: 'The full text of one version of a draft-type document, as plain text. Use `view: diff` to compare two versions.',
    method: 'GET',
    path: '/api/documents/[id]/versions/[versionId]/content',
    params: versionParams,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/content/route'),
  },
  {
    name: 'document-version-content-replace',
    domain: 'review',
    summary: 'Replace the text of a draft version',
    description:
      'Replaces a draft’s whole text over `ifMatch`, the `contentHash` last read (else 409). ' +
      'A draft not yours from this chat: a proposal. Then the person files or submits it.',
    method: 'PUT',
    path: '/api/documents/[id]/versions/[versionId]/content',
    params: versionParams,
    body: replaceContentRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/content/route'),
  },
  {
    name: 'document-version-file-replace',
    domain: 'review',
    summary: 'Replace the file of a draft version',
    description:
      'Replaces the file of a draft that is not text (a PDF, a drawing, an image) with `files[0]` of the same kind, over ' +
      '`fields.ifMatch`, the `contentHash` last read (else 409). A draft not yours from this chat: a proposal. Then the ' +
      'person files or submits it.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/file',
    params: versionParams,
    body: uploadBodySchemaWith({
      ifMatch: z.string().min(1).describe('The draft’s `contentHash`, from document-version-get `view: one`.'),
    }),
    bodyEncoding: 'multipart',
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/file/route'),
  },
  {
    name: 'document-version-diff',
    domain: 'review',
    summary: 'Compare the text of two versions',
    description:
      'Both versions (state and full text) side by side, `from` and `to`, ids from `view: list`.',
    method: 'GET',
    path: '/api/documents/[id]/versions/diff',
    params: documentParams,
    query: versionDiffQuery,
    load: () => import('@/app/api/documents/[id]/versions/diff/route'),
  },
  {
    name: 'document-version-reviewer-list',
    domain: 'review',
    summary: 'List who can be asked to review a document',
    description:
      'The colleagues who hold edit rights on the document’s project and can be named as reviewers. ' +
      'Their user ids go into `reviewerUserIds` of document-version-change `act: submit`.',
    method: 'GET',
    path: '/api/documents/[id]/versions/reviewers',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/versions/reviewers/route'),
  },
  {
    name: 'document-version-submit',
    domain: 'review',
    summary: 'Send a draft version to review',
    description:
      'Submits a draft for review. `reviewerUserIds` (from people-list `of: reviewers`; empty asks the assignees) or `reviewer`, one colleague by name or email; `orderMessage` the one-sentence order, `dueAt` optional. ' +
      'Reviewers then approve, reject or request changes.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/submit',
    params: versionParams,
    body: submitRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/submit/route'),
  },
  {
    name: 'document-version-approve',
    domain: 'review',
    summary: 'Approve a version under review',
    description:
      'Approves a version in review and makes it the current one. `ifMatch` (required) is the `contentHash` the reviewer read; a mismatch is a 409. ' +
      'A draft started before the current version answers 409 `stale_draft` with both versions; ask the person, who alone lets it go over the newer one.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/approve',
    params: versionParams,
    body: agentApproveRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/approve/route'),
  },
  {
    name: 'document-version-reject',
    domain: 'review',
    summary: 'Reject a version under review',
    description:
      'Refuses a version in review. A `comment` saying why is required, and `ifMatch`, the `contentHash` the reviewer read.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/reject',
    params: versionParams,
    body: agentRefuseRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/reject/route'),
  },
  {
    name: 'document-version-request-changes',
    domain: 'review',
    summary: 'Ask for changes on a version under review',
    description:
      'Sends a version in review back for rework. `comment` is required, and `ifMatch`, the `contentHash` the reviewer read; `delegateRevision` hands the rework to ' + PRODUCT_NAME + ' as a task.',
    method: 'POST',
    path: '/api/documents/[id]/versions/[versionId]/changes',
    params: versionParams,
    body: agentRefuseRequestSchema,
    load: () => import('@/app/api/documents/[id]/versions/[versionId]/changes/route'),
  },
  {
    name: 'annotation-list',
    domain: 'review',
    summary: 'List the annotations on a document',
    description:
      'Every annotation on the document: place, status, assignee, replies, and ' + PRODUCT_NAME + '’s open proposals. ' +
      'A finding carries `finding` and `alsoIn` (the same finding on other documents). ' +
      'A row of kind `change`, numbered from 1,000,001, is a change a comparison wrote, not an annotation: ' +
      'it belongs to the change list and never counts as open.',
    method: 'GET',
    path: '/api/documents/[id]/annotations',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/annotations/route'),
  },
  {
    name: 'annotation-create',
    domain: 'review',
    summary: 'Place an annotation on a document',
    description:
      'Sets an annotation (page position or text range) with a body; returns its number. Unless `proposed: false` it is a proposal ' +
      'the person accepts; `proposed: false` applies it at once where the office lets agents act. Everyone in the document sees ' +
      'it, so read the document’s annotations first (`issue-get` `view: list`) so nothing is marked twice. It is stored on the revision `versionId` ' +
      'names (else the current one) and, when a newer revision is current, carried on to it at once; `kind` stays `defect` unless ' +
      'given. A check’s result is a ' +
      '`finding` (not_read only on a region) with its evidence in `basis`; `findingGroupId` links it to the same finding elsewhere. `mentions` are told. On a model: a point on page 1 and a `viewpoint`; no `camera` frames its `selection`.',
    method: 'POST',
    path: '/api/documents/[id]/annotations',
    params: documentParams,
    body: createAnnotationRequestSchema,
    examples: [
      {
        params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' },
        body: { page: 2, shape: 'region', x: 0.42, y: 0.31, w: 0.18, h: 0.12, kind: 'question', body: 'Is this door 90 cm clear?' },
      },
    ],
    load: () => import('@/app/api/documents/[id]/annotations/route'),
  },
  {
    name: 'annotation-batch-create',
    domain: 'review',
    summary: 'Place many annotations at once',
    description:
      'Up to 200 points or regions on one document at once, all or none (the places a count found); on a text file each ' +
      'needs its `passage`. ' +
      'A shared `findingGroupId` makes them one finding.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/batch',
    params: documentParams,
    body: createAnnotationBatchRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/batch/route'),
  },
  {
    name: 'annotation-get',
    domain: 'review',
    summary: 'Read one annotation with its thread',
    description: 'One annotation with its thread, status and carry links (id from `view: list`).',
    method: 'GET',
    path: '/api/documents/[id]/annotations/[annotationId]',
    params: annotationParams,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/route'),
  },
  {
    name: 'annotation-update',
    domain: 'review',
    summary: 'Change, resolve or reassign an annotation',
    description:
      'Rewords, assigns, dates, resolves or dismisses an annotation. `note` is required: one sentence on what you changed, ' +
      'posted as your reply in its thread. `expectedStatus` guards a colleague’s change.',
    method: 'PATCH',
    path: '/api/documents/[id]/annotations/[annotationId]',
    params: annotationParams,
    body: agentUpdateAnnotationRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/route'),
  },
  {
    name: 'annotation-set-aside',
    domain: 'review',
    summary: 'Set a finding aside with a reason',
    description:
      'Closes a finding with a `reason` (and a short `note`); a later check does not raise the same finding here or on the next revision. Undo: `act: set-aside-undo`.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/[annotationId]/set-aside',
    params: annotationParams,
    body: setAsideRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/set-aside/route'),
  },
  {
    name: 'annotation-set-aside-undo',
    domain: 'review',
    summary: 'Undo setting a finding aside',
    description: 'Takes a set-aside finding back to where it was, so later checks raise it again.',
    method: 'DELETE',
    path: '/api/documents/[id]/annotations/[annotationId]/set-aside',
    params: annotationParams,
    destructive: false,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/set-aside/route'),
  },
  {
    name: 'annotation-recheck',
    domain: 'review',
    summary: 'Recheck an older revision’s open marks here',
    description:
      'What became of each open mark of `older` on this revision: `verdict` fixed, still, changed (a person checks) or gone; ' +
      'null with a `reason`. `placed` is its box now; `method` decision is a suggestion with `sure`. Read-only; with the ' +
      'person’s yes, resolve the older mark; the person carries one over where `canCarry`.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/recheck',
    params: documentParams,
    body: annotationRecheckBodySchema,
    readOnly: true,
    examples: [{ params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' }, body: { older: '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11' } }],
    load: () => import('@/app/api/documents/[id]/annotations/recheck/route'),
  },
  {
    name: 'annotation-delete',
    domain: 'review',
    summary: 'Delete one of your own annotations',
    description:
      'Deletes your own annotation for good; a discussed or carried one is refused (409): resolve it with `act: update`.',
    method: 'DELETE',
    path: '/api/documents/[id]/annotations/[annotationId]',
    params: annotationParams,
    destructive: true,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/route'),
  },
  {
    name: 'annotation-reply-create',
    domain: 'review',
    summary: 'Reply in an annotation’s thread',
    description:
      'Replies in an annotation’s thread; the flag that addresses the agent, or a mention of it, asks it to answer.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/[annotationId]/replies',
    params: annotationParams,
    body: createReplyRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/replies/route'),
  },
  {
    name: 'annotation-reply-update',
    domain: 'review',
    summary: 'Reword one of your own replies',
    description:
      'Rewords one’s own reply while the annotation is live and ' + PRODUCT_NAME + ' has not taken it up (else 409). Returns the annotation with its thread.',
    method: 'PATCH',
    path: '/api/documents/[id]/annotations/[annotationId]/replies/[replyId]',
    params: replyParams,
    body: updateReplyRequestSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/replies/[replyId]/route'),
  },
  {
    name: 'annotation-reply-delete',
    domain: 'review',
    summary: 'Take back one of your own replies',
    description:
      'Deletes one’s own reply while the annotation is live and ' + PRODUCT_NAME + ' has not taken it up (else 409), permanently.',
    method: 'DELETE',
    path: '/api/documents/[id]/annotations/[annotationId]/replies/[replyId]',
    params: replyParams,
    destructive: true,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/replies/[replyId]/route'),
  },
  {
    name: 'document-thread-ensure',
    domain: 'review',
    summary: 'Open the caller’s conversation about a document',
    description:
      'The id of the caller’s own conversation about this document, created (optional `title`) the first time. Use it with the conversation operations.',
    method: 'POST',
    path: '/api/documents/[id]/thread',
    params: documentParams,
    body: documentThreadRequestSchema,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/thread/route'),
  },

  {
    name: 'document-quarantine-get',
    domain: 'review',
    summary: 'Read why a document is held and who may allow it',
    description:
      'For a document held back by upload screening: the reason and what the caller may do (ask for it to be allowed, or allow it as a reviewer). ' +
      'The uploader’s next call is document-update `act: request-allow`; allowing it is a reviewer’s own decision.',
    method: 'GET',
    path: '/api/documents/[id]/quarantine',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/quarantine/route'),
  },
  {
    name: 'document-quarantine-allow-request',
    domain: 'review',
    summary: 'Ask a reviewer to allow a held upload',
    description:
      'The uploader asks the project’s reviewers to allow their held file through; notifies them, changes nothing else. No body.',
    method: 'POST',
    path: '/api/documents/[id]/quarantine/request-release',
    params: documentParams,
    idempotent: true,
    load: () => import('@/app/api/documents/[id]/quarantine/request-release/route'),
  },
  {
    name: 'document-quarantine-allow',
    domain: 'review',
    summary: 'Allow a held document out of quarantine through screening',
    description:
      'A reviewer allows a held file through screening so it reads like any other document. Needs the reviewer permission ' +
      '(see document-get `view: quarantine`). No body; the decision cannot be taken back.',
    method: 'POST',
    path: '/api/documents/[id]/quarantine/release',
    params: documentParams,
    destructive: true,
    sensitivity: 'control',
    load: () => import('@/app/api/documents/[id]/quarantine/release/route'),
  },
  {
    name: 'quarantine-decide',
    domain: 'review',
    summary: 'Allow, delete or recheck several held documents at once',
    description:
      'A reviewer decides about up to 50 held documents from document-list `view: quarantine`: `allow` reads each like any upload, ' +
      '`delete` removes each for good, `recheck` screens each again with today’s rules (a match holds it again). ' +
      'Each is checked on its own; `results` holds one `{ id, outcome }` each: allowed, rechecking, deleted, ' +
      'changed (someone decided first), not_found, forbidden or failed. It cannot be taken back.',
    method: 'POST',
    path: '/api/quarantine/decisions',
    body: quarantineDecisionsSchema,
    destructive: true,
    sensitivity: 'control',
    examples: [{ body: { decision: 'allow', documentIds: ['doc_1', 'doc_2'] } }],
    load: () => import('@/app/api/quarantine/decisions/route'),
  },

  {
    name: 'document-revision-compare',
    domain: 'review',
    summary: 'Compare a document visually with the one it replaces',
    description:
      'Marks what changed on one page between the older document (`older`, an id) and this one: boxed regions plus short sentences. Both must be readable and screened. Candidates: document-find `mode: revision-candidates`. ' +
      "Also lays a consultant's plan (`older`) on ours: `openings` lists each tagged opening of either plan (printed `tag`, `size`, `side`, box on this page) with `counterpart` `wall` when the other plan draws the wall through there, else `opening`. " + '`moves` lists what was taken away at one place and drawn again elsewhere (a door moved along its wall): `before` and `after` on this page, `shift_mm` on the sheet (x right, y down), `shift_m` in metres of the building with its `scale` only where the plan’s scale was confirmed, else null.',
    method: 'POST',
    path: '/api/documents/[id]/revision-compare',
    params: documentParams,
    body: revisionCompareBodySchema,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/revision-compare/route'),
  },
  {
    name: 'document-revision-link-set',
    domain: 'review',
    summary: 'Confirm or take back a revision link',
    description:
      'States that this document replaces `older` (`linked: true`) or refuses it for good (`linked: false`); with `reopen: true` too, the decision is undone and the pair asked about again. ' +
      'Both documents must be in the same collection and the caller needs write access.',
    method: 'PUT',
    path: '/api/documents/[id]/revision',
    params: documentParams,
    body: revisionLinkSchema,
    load: () => import('@/app/api/documents/[id]/revision/route'),
  },
  {
    name: 'document-revision-candidates',
    domain: 'review',
    summary: 'Find documents a new file could replace',
    description:
      'For file names about to be added to one `shelf` (`names`, optional target `folders`), lists existing documents each could be a new revision of. `unambiguous` is true only for a higher index in the name and one candidate; otherwise, as with a newer date alone, ask the person before linking. Read-only; feeds document-revision-change `act: link`.',
    method: 'POST',
    path: '/api/documents/revision-candidates',
    body: revisionCandidatesRequestSchema,
    shelfSelector: { in: 'body', required: true },
    readOnly: true,
    load: () => import('@/app/api/documents/revision-candidates/route'),
  },
  {
    name: 'document-annotations-export',
    domain: 'review',
    summary: 'Export a document’s annotations as a file',
    description:
      'The document’s annotations as one file: PDF (default), Word (docx) or Markdown (md), open or all, current revision or ' +
      'every one. An attached resource up to 5 MiB; Markdown comes back as text. For the data use issue-get `view: list`.',
    method: 'GET',
    path: '/api/documents/[id]/annotations/export',
    params: documentParams,
    query: z.object({
      format: z.enum(ANNOTATION_EXPORT_FORMATS).optional().describe('pdf (default), docx or md.'),
      scope: z.enum(ANNOTATION_EXPORT_SCOPES).optional().describe('open (default): what still asks something; all: closed ones too.'),
      revision: z.enum(ANNOTATION_EXPORT_REVISIONS).optional().describe('current (default), or all to include earlier revisions’ closed annotations.'),
      includeProposals: z.enum(['0', '1']).optional().describe('1 adds ' + PRODUCT_NAME + '’s untaken proposals under a heading of their own.'),
    }),
    binaryResponse: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    load: () => import('@/app/api/documents/[id]/annotations/export/route'),
  },
  {
    name: 'project-annotations-export',
    domain: 'review',
    summary: 'Export a project’s open items as a file',
    description:
      'The project’s open items as one file: PDF (default), Word (docx) or Markdown (md), filtered like issue-get `view: project-list`. ' +
      'An attached resource up to 5 MiB; Markdown comes back as text. Refused above 1000 matches: narrow the filters.',
    method: 'GET',
    path: '/api/projects/[id]/annotations/export',
    params: projectParams,
    query: projectProtocolQuerySchema,
    binaryResponse: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    load: () => import('@/app/api/projects/[id]/annotations/export/route'),
  },

  {
    name: 'document-measure',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Measure lengths, areas and rooms, or count a symbol, on a page of a PDF drawing',
    description:
      'Measures a page of the document’s current version from its linework, by `operation`: `room` gives the area from ' +
      'the walls, doors closed, with outline `points` and stamp; `rooms_detected` every room (keep them with ' +
      'drawing-change `act: rooms-keep`), each with its `name` (from a legend on the sheet) and empty `points` where its walls do not close; ' +
      '`count` one kind of symbol in an area (two corners, none for the page): name it in `what` or point at one; sure places ' +
      '(`total`, `boxes`), `unsure` ones and `suggestions` apart; `snap` where points tie to linework. Returns a number ' +
      'with its interval, provenance and scale state, a count, or none with a `code` and remedy. State a number with its interval; never recompute one. Keep it with annotation-create (a room as a `polygon` on its `points`).',
    method: 'POST',
    path: '/api/documents/[id]/measure',
    params: documentParams,
    body: measureRequestSchema,
    readOnly: true,
    examples: [
      {
        params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' },
        body: { page: 1, operation: 'distance', points: [[0.21, 0.4], [0.36, 0.4]] },
      },
    ],
    load: () => import('@/app/api/documents/[id]/measure/route'),
  },
  {
    name: 'document-rooms-keep',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Keep detected rooms of a PDF drawing on the sheet',
    description:
      'Keeps rooms `rooms_detected` found on a page as measurements on the sheet: each a polygon on its outline with its ' +
      'area, interval and provenance.',
    method: 'POST',
    path: '/api/documents/[id]/rooms',
    params: documentParams,
    body: keepRoomsRequestSchema,
    load: () => import('@/app/api/documents/[id]/rooms/route'),
  },
  {
    name: 'drawing-calibration-list',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'List the calibrations of a PDF drawing',
    description:
      'The calibrations people set on the document’s current version, oldest first: each a region of a page, two reference points and the ' +
      'true length between them in metres, places as shares of the page (origin top left). `status` defaults to `active`; ' +
      '`canCalibrate` says whether the caller may set one. Paged by `cursor`. A new version starts with none.',
    method: 'GET',
    path: '/api/documents/[id]/calibrations',
    params: documentParams,
    query: listCalibrationsQuerySchema,
    load: () => import('@/app/api/documents/[id]/calibrations/route'),
  },
  {
    name: 'drawing-calibration-set',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Set the scale of a region of a PDF drawing',
    description:
      'Calibrates a region of a page of the document’s current version from two reference points and the true length between them, ' +
      'superseding the calibration of the same region. Both points lie inside `region`, which is never the whole page by default. ' +
      'Regions on one page lie apart or one wholly inside another (a 1:20 detail inside a 1:100 sheet; the smaller one holds there); ' +
      'a region that partly overlaps an active one is refused (409, code `region-overlaps`, `overlapping` names it). ' +
      'A file that is not a PDF is refused (422), a document with no version too (409). Returns the calibration.',
    method: 'POST',
    personDecides: true,
    path: '/api/documents/[id]/calibrations',
    params: documentParams,
    body: setCalibrationRequestSchema,
    examples: [
      {
        params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' },
        body: {
          page: 1,
          region: { x: 0.05, y: 0.08, w: 0.45, h: 0.8 },
          from: { x: 0.12, y: 0.62 },
          to: { x: 0.31, y: 0.62 },
          lengthM: 5.4,
        },
      },
    ],
    load: () => import('@/app/api/documents/[id]/calibrations/route'),
  },
  {
    name: 'drawing-calibration-withdraw',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Withdraw a calibration of a PDF drawing',
    description:
      'Withdraws one active calibration (id from document-read `how: calibrations`); its region is uncalibrated again, and the calibration it ' +
      'had superseded is not brought back. One that is not active is refused (409).',
    method: 'POST',
    personDecides: true,
    path: '/api/documents/[id]/calibrations/[calibrationId]/withdraw',
    params: calibrationParams,
    load: () => import('@/app/api/documents/[id]/calibrations/[calibrationId]/withdraw/route'),
  },
] as const satisfies readonly AgentOperation[]
