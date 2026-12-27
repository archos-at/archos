import { mergeOperations } from '../variants'
import { annotationPhotoOperations } from './annotation-photos'
import { bimOperations } from './bim'
import { collaborationOperations } from './collaboration'
import { conversationsOperations } from './conversations'
import { documentRoomOperations } from './document-rooms'
import { drawingReviewOperations } from './drawing-reviews'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { modelMarkOperations } from './model-marks'
import { pageOperations } from './pages'
import { reviewOperations } from './review'
import { reviewMeetingOperations } from './review-meetings'
import { planDrawingOperations } from './plan-drawings'
import { projectIssueOperations } from './project-issues'
import { routesNamed } from './route-named'
import { sheetRevisionOperations } from './sheet-revisions'
import { sitePhotoOperations } from './site-photos'
import { versionDraftOperations } from './version-drafts'

const ROUTES = [
  ...reviewOperations,
  ...pageOperations,
  ...versionDraftOperations,
  ...sheetRevisionOperations,
  ...drawingReviewOperations,
  ...reviewMeetingOperations,
  ...annotationPhotoOperations,
  ...modelMarkOperations,
  ...sitePhotoOperations,
  ...documentRoomOperations,
  ...planDrawingOperations,
  ...bimOperations,
  ...conversationsOperations,
  ...collaborationOperations,
  ...foldersOperations,
  ...projectIssueOperations,
] as const

export const documentVersionGet = mergeOperations({
  name: 'document-version-get',
  domain: 'review',
  summary: 'Read a document’s versions: the list, one, its text, or compare two side by side',
  description:
    'The versions of one document (`id`, a document id) on their way through approval: drafts, ' +
    'versions in review, the published one and those it superseded. `view`: `list` every version with state, author ' +
    'and content hash, where a `versionId` comes from; `one` (the default) a version’s state, reviewers, decisions ' +
    'and `contentHash`, the `ifMatch` of every edit and decision (`versionId`); `content` a version’s full text; ' +
    '`diff` two versions side by side (`from`, `to`). Draft and submit with document-version-change, ' +
    'decide with document-version-decide. The successive uploaded revisions of a sheet are ' +
    'document-revision-get.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-version-get']),
})

export const documentVersionChange = mergeOperations({
  name: 'document-version-change',
  domain: 'review',
  summary: 'Draft, edit, submit, withdraw, publish or discard a document version',
  description:
    'Moves a version of a document (`id`; `versionId` from document-version-get) through drafting. ' +
    '`act`: `fork` starts a draft from the published version (no versionId); `restore` starts one from ' +
    'an older signed-off version; `edit` replaces a draft’s whole text; `edit-page` ' +
    'adds a paragraph to a wiki page or changes its text (no versionId); `submit` sends a draft to review, asking for ' +
    'approval (reviewers from people-list `of: reviewers`); `withdraw` takes it back out of review; `publish` ' +
    'files a draft as the current version; `discard` drops a draft nobody will sign off. A reviewer approves, rejects ' +
    'or asks for changes with document-version-decide. Edits carry `ifMatch`, the `contentHash` last read; a mismatch ' +
    'is 409. A 409 `stale_draft` means a newer version exists: ask the person.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-version-change']),
})

export const documentVersionDecide = mergeOperations({
  name: 'document-version-decide',
  domain: 'review',
  summary: 'Approve, reject or ask for changes on a document version under review',
  description:
    'The reviewer’s decision on a version in review (`id`, a document id; `versionId` from ' +
    'document-version-get). `act`: `approve` makes it the current version; `reject` refuses it and ' +
    '`request-changes` sends it back for rework, both with a `comment` saying why. Every decision carries `ifMatch`, ' +
    'the `contentHash` the reviewer read; a mismatch is 409, and a 409 `stale_draft` means a newer version exists: ' +
    'ask the person. Drafts and submitting are document-version-change.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-version-decide']),
})

export const documentRevisionGet = mergeOperations({
  name: 'document-revision-get',
  domain: 'review',
  summary: 'Read a sheet’s revisions, the open revision question, what changed, or a visual compare',
  description:
    'The revisions of one sheet (`id`, a document id): uploads that replace one another, unlike ' +
    'the text versions of document-version-get. `view`: `list` newest first with number, title-block code and date, ' +
    'uploader and review; `one` (the default) one revision as it stood (`versionId` from the list) with its ' +
    'items as of `asOf`; `question` whether this document looks like the next revision of another, to put to the ' +
    'person once; `changes` what changed since the revision before, page by page, each change in words with its box, ' +
    'or that the revision is still being read or compared; ' +
    '`compare` marks what changed on one page against an older document (`older`), or lays a consultant’s plan ' +
    'on ours (openings, moved parts), and stores nothing. Link, answer, align or note with document-revision-change; ' +
    'upload the next revision with document-upload `as: revision`.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-revision-get']),
})

export const documentRevisionChange = mergeOperations({
  name: 'document-revision-change',
  domain: 'review',
  summary: 'Link or unlink a sheet revision, answer the revision question, align or compare two revisions again, note changes seen',
  description:
    'Settles how the revisions of a sheet relate (`id`, the newer document). `act`: `link` states ' +
    'that it replaces `older` (`linked: true`) or takes that back (`linked: false`); `answer` answers ' +
    'document-revision-get `view: question` once the person said yes or no (yes links every sheet it named, compares ' +
    'them and carries open issues over); `align` gives two matching points on a page when two revisions could not be ' +
    'laid over each other; `compare-again` runs a comparison that broke off or never came; `seen` notes change items (from `view: changes`) as seen.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['document-revision-change']),
})

export const issueGet = mergeOperations({
  name: 'issue-get',
  domain: 'review',
  summary: 'Read issues (annotations, defects, open points) of a document, a project or every project: what is open for me, one with its thread, recheck, site photo checks, or draft one from an answer',
  description:
    'Issues are the annotations (marks, findings, open points) on the pages of a document or on a ' +
    'building model, each with a thread of replies. `view`: `list` (the default) every issue on one document ' +
    '(`id`, a document id) with place, status, assignee, replies and proposals; `project-list` the issues of one project ' +
    '(`projectId`) or, without it, of every project the person may open, each with its project and a `total`: `assignee: me` is what is ' +
    'open for the person, `since` (a day, or days back such as -7d) with `status: all` what changed; it lists issues only, and with `assignee: me` ' +
    '`alsoWaiting` counts the reviews, task runs and other requests that inbox-get `filter: requests` lists. Those handed over from an ' +
    'answer stand under `issues`; `project-one` one of these with the answer it came from ' +
    '(`projectId`; `issueId`), `project-chat` those one chat’s answers became (`conversationId`); `one` one issue with its thread (`annotationId` from a list); `recheck` what became of an ' +
    'older revision’s open marks on this one (`older`); `site-photo-check` which marks a site photo was found ' +
    'to show; `answer-draft` the annotation an answer would set, drafted but not set. Photos, model views and exports as PDF, Word, Markdown or BCF: issue-file-get. Write issues with ' +
    'annotation-create, issue-change and issue-import, their threads with issue-comment-change.',
  discriminator: 'view',
  defaultValue: 'list',
  variants: routesNamed(ROUTES, MERGED_ROUTES['issue-get']),
})

export const issueFileGet = mergeOperations({
  name: 'issue-file-get',
  domain: 'review',
  summary: 'Read an issue’s photo or model view, or export issues as a PDF, Word, Markdown or BCF file',
  description: 'What an issue (an annotation) shows, and issues as a file, by `view`. The issues themselves: issue-get.',
  valueText: {
    photo: '`photo` a photo on an issue or reply (`photoId`).',
    viewpoint: '`viewpoint` the camera a mark on a building model was set in, or the one `viewpointId` names.',
    'viewpoint-snapshot': '`viewpoint-snapshot` the picture of that camera (`viewpointId`).',
    export: '`export` a document’s issues (`id`, a document id) as a PDF, Word or Markdown file.',
    'project-export': '`project-export` a project’s open points (`projectId`) the same way.',
    bcf: '`bcf` downloads a building model’s marks as a BCF file for Revit, ArchiCAD or Solibri.',
  },
  discriminator: 'view',
  variants: routesNamed(ROUTES, MERGED_ROUTES['issue-file-get']),
})

export const issueChange = mergeOperations({
  name: 'issue-change',
  domain: 'review',
  summary: 'Change, resolve, set aside, remind, hand back or delete an issue; check a site photo against them',
  description:
    'Changes issues (annotations) on a document (`id`, a document id; `annotationId` from ' +
    'issue-get). `act`: `update` rewords, assigns, dates, resolves or dismisses one and needs `note`, what you ' +
    'changed; `delete` deletes your own for good; `set-aside` closes a finding with a reason so later checks do not ' +
    'raise it again, `set-aside-undo` takes that back; `remind` nudges whoever holds an item; `send-done` hands the ' +
    'items you marked done to `to` to check; `site-photo-check` asks which open marks a site photo shows, ' +
    '`site-photo-decide` closes a mark it shows fixed or says not yet, only on the person’s word; `project-update` ' +
    'reassigns, dates, rewords, resolves or reopens an issue that came from an answer (`projectId`; `issueId`). Place one issue ' +
    'with annotation-create, many or from a BCF file with issue-import; replies and photos: ' +
    'issue-comment-change.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['issue-change']),
})

export const issueImport = mergeOperations({
  name: 'issue-import',
  domain: 'review',
  summary: 'Set many issues at once, from a list or a BCF file',
  description: 'Makes issues from something else, by `from`. One issue: annotation-create.',
  valueText: {
    list:
      '`list` places up to 200 issues on a document at once (`id`, a document id), all or none, each like ' +
      'annotation-create.',
    bcf: '`bcf` brings the topics of a BCF file onto a building model.',
    'answer-to-project':
      '`answer-to-project` hands an answer, or a finding in it, over as an open point of the project (`projectId`) with an ' +
      'assignee and a due date, on no document.',
  },
  discriminator: 'from',
  variants: routesNamed(ROUTES, MERGED_ROUTES['issue-import']),
})

export const issueCommentChange = mergeOperations({
  name: 'issue-comment-change',
  domain: 'review',
  summary: 'Reply in an issue’s thread, reword or take back your reply, remove a photo you added',
  description:
    'The thread of one issue (`id`, the document; `annotationId` from issue-get). `act`: `add` ' +
    'replies (a flag or mention that addresses the agent asks it to answer); `reword` and `take-back` change or ' +
    'delete your own reply (`replyId` from issue-get `view: one`) while the issue is live and nobody took it ' +
    'up; `photo-remove` removes one of your own photos for good; `project-add` replies on an issue that came from an answer ' +
    '(`projectId`; `issueId`).',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['issue-comment-change']),
})

export const reviewGet = mergeOperations({
  name: 'review-get',
  domain: 'review',
  summary: 'Read review work: what waits for your review, a drawing’s review round, its meeting and minutes',
  description: 'Reads review work, by `view`. Act with review-change; the BIM check register is bim-check-get.',
  valueText: {
    queue:
      '`queue` the versions waiting for the person’s review decision across projects, or sent by them (`role`). Everything that waits for the ' +
      'person, reviews, tasks and questions alike, is inbox-get `filter: requests`; their issues are issue-get `view: project-list`, `assignee: me`.',
    round:
      '`round` the newest review round on a drawing (`id`, a document id): who reviews, drafts, responds or ' +
      'follows, their responses, the due day.',
    meeting: '`meeting` the review meeting (Besprechung) running on a drawing and its past minutes.',
    'meeting-proposal': '`meeting-proposal` the sheets and people a new meeting would walk.',
    'minutes-draft': '`minutes-draft` the minutes the ended meeting would keep.',
    minutes: '`minutes` kept minutes (`minutesId` from `meeting`).',
    'minutes-bcf': '`minutes-bcf` kept minutes as BCF.',
  },
  discriminator: 'view',
  variants: routesNamed(ROUTES, MERGED_ROUTES['review-get']),
})

export const reviewChange = mergeOperations({
  name: 'review-change',
  domain: 'review',
  summary: 'Run a review: start, change or close a round, hold a meeting and record decisions, keep minutes',
  description: 'Runs the review of a drawing (`id`, a document id), by `act`. Read its state with review-get.',
  valueText: {
    start:
      '`start` opens a review round with the people taking part (ids from people-list `of: project-members`, ' +
      'guests from people-list `of: review-guests`) and a due day.',
    change: '`change` sets the open round’s due day, note or people, or closes it; a sheet with no open round has nothing to change.',
    respond: '`respond` gives the person’s own response to the open round; the person decides it.',
    'meeting-start': '`meeting-start` starts a meeting (Besprechung) that walks the open items.',
    'meeting-change': '`meeting-change` sets who is present or ends the meeting.',
    'meeting-record': '`meeting-record` records what the meeting decided on an item.',
    'minutes-save': '`minutes-save` keeps the ended meeting’s minutes and can send them to the colleagues’ inbox; guests get nothing.',
  },
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['review-change']),
})

export const bimCheckGet = mergeOperations({
  name: 'bim-check-get',
  domain: 'bim',
  summary: 'Read the BIM check register: the verdicts people recorded on a project’s building rules, or its BCF export',
  description:
    'The check register of a project’s building models (`projectId`). `view`: `list` (the default) ' +
    'the verdicts people recorded on the project’s building rules, which rule, which model revision, who; `export` ' +
    'the whole check register of one model as a BCF archive, a topic per finding. Confirm or withdraw a verdict with ' +
    'bim-check-change.',
  discriminator: 'view',
  defaultValue: 'list',
  variants: routesNamed(ROUTES, MERGED_ROUTES['bim-check-get']),
})

export const bimCheckChange = mergeOperations({
  name: 'bim-check-change',
  domain: 'bim',
  summary: 'Confirm a building rule as met for a model revision, or withdraw that confirmation',
  description:
    'A person’s verdict on a building rule of a project (`projectId`). `act`: `confirm` records that ' +
    'the person judged the rule satisfied for a model revision; `withdraw` takes that back. Read the register with ' +
    'bim-check-get.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['bim-check-change']),
})

export const drawingChange = mergeOperations({
  name: 'drawing-change',
  domain: 'review',
  summary: 'Draw over a plan, or work on its rooms: read a page’s rooms, keep the rooms a measurement detected',
  description:
    'Changes what lies over a plan (`id`, a document id), by `act`; what is there: document-read. The scale of a drawing: ' +
    'drawing-calibration-change.',
  valueText: {
    draw: '`draw` lays an Excalidraw drawing over a page of one version.',
    'drawings-copy': '`drawings-copy` copies an older version’s drawings onto this one.',
    'drawing-delete': '`drawing-delete` removes one drawing for good.',
    'rooms-read': '`rooms-read` reads one page’s rooms once and keeps them.',
    'rooms-keep': '`rooms-keep` keeps rooms a measurement detected, each a polygon with its area.',
  },
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['drawing-change']),
})

export const drawingCalibrationChange = mergeOperations({
  name: 'drawing-calibration-change',
  domain: 'review',
  summary: 'Set or withdraw the scale calibration of a PDF drawing',
  description:
    'The scale of a region of a page of a PDF drawing (`id`, a document id): `act` calibrates it from ' +
    'two points and the true length between them in metres, or withdraws a calibration (ids from ' +
    'document-read `how: calibrations`). Rooms on the drawing: drawing-change.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['drawing-calibration-change']),
})

export const reviewMergedOperations = [
  documentVersionGet,
  documentVersionChange,
  documentVersionDecide,
  documentRevisionGet,
  documentRevisionChange,
  issueGet,
  issueFileGet,
  issueChange,
  issueImport,
  issueCommentChange,
  reviewGet,
  reviewChange,
  bimCheckGet,
  bimCheckChange,
  drawingChange,
  drawingCalibrationChange,
] as const
