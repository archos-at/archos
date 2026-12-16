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
import { reviewOperations } from './review'
import { reviewMeetingOperations } from './review-meetings'
import { routeNamed } from './route-named'
import { sheetRevisionOperations } from './sheet-revisions'
import { sitePhotoOperations } from './site-photos'
import { versionDraftOperations } from './version-drafts'

const ROUTES = [
  ...reviewOperations,
  ...versionDraftOperations,
  ...sheetRevisionOperations,
  ...drawingReviewOperations,
  ...reviewMeetingOperations,
  ...annotationPhotoOperations,
  ...modelMarkOperations,
  ...sitePhotoOperations,
  ...documentRoomOperations,
  ...bimOperations,
  ...conversationsOperations,
  ...collaborationOperations,
  ...foldersOperations,
] as const

type ReviewRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends ReviewRouteName>(name: N) => routeNamed(ROUTES, name)

const DOCUMENT_VERSION_GET = MERGED_ROUTES['document-version-get']
const DOCUMENT_VERSION_CHANGE = MERGED_ROUTES['document-version-change']
const DOCUMENT_VERSION_DECIDE = MERGED_ROUTES['document-version-decide']
const DOCUMENT_REVISION_GET = MERGED_ROUTES['document-revision-get']
const DOCUMENT_REVISION_CHANGE = MERGED_ROUTES['document-revision-change']
const ISSUE_GET = MERGED_ROUTES['issue-get']
const ISSUE_FILE_GET = MERGED_ROUTES['issue-file-get']
const ISSUE_CHANGE = MERGED_ROUTES['issue-change']
const ISSUE_IMPORT = MERGED_ROUTES['issue-import']
const ISSUE_COMMENT_CHANGE = MERGED_ROUTES['issue-comment-change']
const REVIEW_GET = MERGED_ROUTES['review-get']
const REVIEW_CHANGE = MERGED_ROUTES['review-change']
const BIM_CHECK_GET = MERGED_ROUTES['bim-check-get']
const BIM_CHECK_CHANGE = MERGED_ROUTES['bim-check-change']
const DRAWING_CHANGE = MERGED_ROUTES['drawing-change']
const DRAWING_CALIBRATION_CHANGE = MERGED_ROUTES['drawing-calibration-change']

const ONE_ACT = 'describe-operation with `variant` shows one value’s input.'

export const documentVersionGet = mergeOperations({
  name: 'document-version-get',
  domain: 'review',
  summary: 'Read a document’s versions (Freigabe): the list, one, its text, or compare two side by side',
  description:
    'The versions of one document (`params.id`, a document id) on their way through approval (Freigabe): drafts, ' +
    'versions in review, the published one and those it superseded. `view`: `list` every version with state, author ' +
    'and content hash, where a `versionId` comes from; `one` (the default) a version’s state, reviewers, decisions ' +
    'and `contentHash`, the `ifMatch` of every edit and decision (`params.versionId`); `content` a version’s full text; ' +
    '`diff` two versions side by side (`query.from`, `query.to`). Draft and submit with document-version-change, ' +
    'decide with document-version-decide. The successive uploaded revisions (Fassungen) of a sheet are ' +
    'document-revision-get. ' +
    ONE_ACT,
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(DOCUMENT_VERSION_GET.list),
    one: route(DOCUMENT_VERSION_GET.one),
    content: route(DOCUMENT_VERSION_GET.content),
    diff: route(DOCUMENT_VERSION_GET.diff),
  },
})

export const documentVersionChange = mergeOperations({
  name: 'document-version-change',
  domain: 'review',
  summary: 'Draft, edit, submit, withdraw, publish or discard a document version (Freigabe)',
  description:
    'Moves a version of a document (`params.id`; `params.versionId` from document-version-get) through drafting ' +
    '(Freigabe). `act`: `fork` starts a draft from the published version (no versionId); `restore` starts one from ' +
    'an older signed-off version; `edit` replaces a draft’s whole text; `submit` sends a draft to review, asking for ' +
    'approval (reviewers from document-version-reviewer-list); `withdraw` takes it back out of review; `publish` ' +
    'files a draft as the current version; `discard` drops a draft nobody will sign off. A reviewer approves, rejects ' +
    'or asks for changes with document-version-decide. Edits carry `ifMatch`, the `contentHash` last read; a mismatch ' +
    'is 409. A 409 `stale_draft` means a newer version exists: ask the person. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    fork: route(DOCUMENT_VERSION_CHANGE.fork),
    restore: route(DOCUMENT_VERSION_CHANGE.restore),
    edit: route(DOCUMENT_VERSION_CHANGE.edit),
    submit: route(DOCUMENT_VERSION_CHANGE.submit),
    withdraw: route(DOCUMENT_VERSION_CHANGE.withdraw),
    publish: route(DOCUMENT_VERSION_CHANGE.publish),
    discard: route(DOCUMENT_VERSION_CHANGE.discard),
  },
})

export const documentVersionDecide = mergeOperations({
  name: 'document-version-decide',
  domain: 'review',
  summary: 'Approve, reject or ask for changes on a document version under review (Freigabe)',
  description:
    'The reviewer’s decision on a version in review (`params.id`, a document id; `params.versionId` from ' +
    'document-version-get). `act`: `approve` makes it the current version; `reject` refuses it and ' +
    '`request-changes` sends it back for rework, both with a `comment` saying why. Every decision carries `ifMatch`, ' +
    'the `contentHash` the reviewer read; a mismatch is 409, and a 409 `stale_draft` means a newer version exists: ' +
    'ask the person. Drafts and submitting are document-version-change. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    approve: route(DOCUMENT_VERSION_DECIDE.approve),
    reject: route(DOCUMENT_VERSION_DECIDE.reject),
    'request-changes': route(DOCUMENT_VERSION_DECIDE['request-changes']),
  },
})

export const documentRevisionGet = mergeOperations({
  name: 'document-revision-get',
  domain: 'review',
  summary: 'Read a sheet’s revisions (Fassungen), the open revision question, what changed, or a visual compare',
  description:
    'The revisions (Fassungen) of one sheet (`params.id`, a document id): uploads that replace one another, unlike ' +
    'the text versions of document-version-get. `view`: `list` newest first with number, title-block code and date, ' +
    'uploader and review; `one` (the default) one revision as it stood (`params.versionId` from the list) with its ' +
    'items as of `asOf`; `question` whether this document looks like the next revision of another, to put to the ' +
    'person once; `changes` what changed since the revision before, page by page, each change in words with its box; ' +
    '`compare` marks what changed on one page against an older document (`body.older`), or lays a consultant’s plan ' +
    'on ours (openings, moved parts), and stores nothing. Link, answer, align or note with document-revision-change; ' +
    'upload the next revision with document-revision-upload. ' +
    ONE_ACT,
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(DOCUMENT_REVISION_GET.list),
    one: route(DOCUMENT_REVISION_GET.one),
    question: route(DOCUMENT_REVISION_GET.question),
    changes: route(DOCUMENT_REVISION_GET.changes),
    compare: route(DOCUMENT_REVISION_GET.compare),
  },
})

export const documentRevisionChange = mergeOperations({
  name: 'document-revision-change',
  domain: 'review',
  summary: 'Link or unlink a sheet revision, answer the revision question, align two revisions, note changes seen',
  description:
    'Settles how the revisions (Fassungen) of a sheet relate (`params.id`, the newer document). `act`: `link` states ' +
    'that it replaces `body.older` (`linked: true`) or takes that back (`linked: false`); `answer` answers ' +
    'document-revision-get `view: question` once the person said yes or no (yes links every sheet it named, compares ' +
    'them and carries open issues over); `align` gives two matching points on a page when two revisions could not be ' +
    'laid over each other; `seen` notes change items (from `view: changes`) as seen. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    link: route(DOCUMENT_REVISION_CHANGE.link),
    answer: route(DOCUMENT_REVISION_CHANGE.answer),
    align: route(DOCUMENT_REVISION_CHANGE.align),
    seen: route(DOCUMENT_REVISION_CHANGE.seen),
  },
})

export const issueGet = mergeOperations({
  name: 'issue-get',
  domain: 'review',
  summary: 'Read issues (Anmerkungen, open points) of a document or project: lists, one with its thread, recheck, site photo checks',
  description:
    'Issues are the annotations (Anmerkungen, marks, findings, open points) on the pages of a document or on a ' +
    'building model, each with a thread of replies. `view`: `list` (the default) every issue on one document ' +
    '(`params.id`, a document id) with place, status, assignee, replies and proposals; `project-list` a project’s ' +
    'open points across its documents (`params.id`, a project id; filter by status, assignee, due; paged by ' +
    '`cursor`); `one` one issue with its thread (`params.annotationId` from a list); `recheck` what became of an ' +
    'older revision’s open marks on this one (`body.older`); `site-photo-check` which marks a site photo was found ' +
    'to show; `answer-draft` drafts the issue an answer in a conversation would set (`params.id`, the conversation). ' +
    'Photos, model views and exports as PDF, Word, Markdown or BCF: issue-file-get. Write issues with ' +
    'annotation-create, issue-change and issue-import, their threads with issue-comment-change. ' +
    ONE_ACT,
  discriminator: 'view',
  defaultValue: 'list',
  variants: {
    list: route(ISSUE_GET.list),
    'project-list': route(ISSUE_GET['project-list']),
    one: route(ISSUE_GET.one),
    recheck: route(ISSUE_GET.recheck),
    'site-photo-check': route(ISSUE_GET['site-photo-check']),
    'answer-draft': route(ISSUE_GET['answer-draft']),
    'unread-anchors': route(ISSUE_GET['unread-anchors']),
  },
})

export const issueFileGet = mergeOperations({
  name: 'issue-file-get',
  domain: 'review',
  summary: 'Read an issue’s photo or model view, or export issues as a PDF, Word, Markdown or BCF file',
  description:
    'What an issue (annotation, Anmerkung) shows, and issues as a file. `view`: `photo` a photo on an issue or reply ' +
    '(`params.photoId`); `viewpoint` the camera a mark on a building model was set in, `viewpoint-snapshot` its ' +
    'picture; `export` a document’s issues (`params.id`, a document id) as a PDF, Word or Markdown file; ' +
    '`project-export` a project’s open points (`params.id`, a project id) the same way; `bcf` downloads a building ' +
    'model’s marks as a BCF file for Revit, ArchiCAD or Solibri. The issues themselves: issue-get. ' +
    ONE_ACT,
  discriminator: 'view',
  variants: {
    photo: route(ISSUE_FILE_GET.photo),
    viewpoint: route(ISSUE_FILE_GET.viewpoint),
    'viewpoint-snapshot': route(ISSUE_FILE_GET['viewpoint-snapshot']),
    export: route(ISSUE_FILE_GET.export),
    'project-export': route(ISSUE_FILE_GET['project-export']),
    bcf: route(ISSUE_FILE_GET.bcf),
  },
})

export const issueChange = mergeOperations({
  name: 'issue-change',
  domain: 'review',
  summary: 'Change, resolve, set aside, remind, hand back or delete an issue (Anmerkung); check a site photo against them',
  description:
    'Changes issues (annotations, Anmerkungen) on a document (`params.id`, a document id; `params.annotationId` from ' +
    'issue-get). `act`: `update` rewords, assigns, dates, resolves or dismisses one, or carries it to the current ' +
    'revision; `delete` deletes your own for good; `set-aside` closes a finding with a reason so later checks do not ' +
    'raise it again, `set-aside-undo` takes that back; `remind` nudges whoever holds an item; `send-done` hands the ' +
    'items you marked done to `body.to` to check; `site-photo-check` asks which open marks a site photo shows, ' +
    '`site-photo-decide` closes a mark it shows fixed or says not yet, only on the person’s word. Place one issue ' +
    'with annotation-create, many or from a BCF file or an answer with issue-import; replies and photos: ' +
    'issue-comment-change. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    update: route(ISSUE_CHANGE.update),
    delete: route(ISSUE_CHANGE.delete),
    'set-aside': route(ISSUE_CHANGE['set-aside']),
    'set-aside-undo': route(ISSUE_CHANGE['set-aside-undo']),
    remind: route(ISSUE_CHANGE.remind),
    'send-done': route(ISSUE_CHANGE['send-done']),
    'site-photo-check': route(ISSUE_CHANGE['site-photo-check']),
    'site-photo-decide': route(ISSUE_CHANGE['site-photo-decide']),
  },
})

export const issueImport = mergeOperations({
  name: 'issue-import',
  domain: 'review',
  summary: 'Set many issues (Anmerkungen) at once: from a list, a BCF file, or a conversation’s answer',
  description:
    'Makes issues from something else. `from`: `list` places up to 200 issues on a document at once (`params.id`, ' +
    'a document id), all or none, each like annotation-create; `bcf` brings the topics of a BCF file onto a building ' +
    'model; `answer` sets a conversation’s answer as an issue (`params.id`, the conversation; issue-get ' +
    '`view: answer-draft` shows what it would set), the person’s own step. One issue: annotation-create. ' +
    ONE_ACT,
  discriminator: 'from',
  variants: {
    list: route(ISSUE_IMPORT.list),
    bcf: route(ISSUE_IMPORT.bcf),
    answer: route(ISSUE_IMPORT.answer),
  },
})

export const issueCommentChange = mergeOperations({
  name: 'issue-comment-change',
  domain: 'review',
  summary: 'Reply in an issue’s thread, reword or take back your reply, add or remove a photo',
  description:
    'The thread of one issue (`params.id`, the document; `params.annotationId` from issue-get). `act`: `add` ' +
    'replies (a flag or mention that addresses the agent asks it to answer); `reword` and `take-back` change or ' +
    'delete your own reply (`params.replyId` from issue-get `view: one`) while the issue is live and nobody took it ' +
    'up; `photo-add` uploads a JPEG, PNG or WebP photo as your unsent draft on the document (multipart), whose id ' +
    'goes into `photoIds` when you create an issue or reply; `photo-remove` removes one of your own photos for good. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    add: route(ISSUE_COMMENT_CHANGE.add),
    reword: route(ISSUE_COMMENT_CHANGE.reword),
    'take-back': route(ISSUE_COMMENT_CHANGE['take-back']),
    'photo-add': route(ISSUE_COMMENT_CHANGE['photo-add']),
    'photo-remove': route(ISSUE_COMMENT_CHANGE['photo-remove']),
  },
})

export const reviewGet = mergeOperations({
  name: 'review-get',
  domain: 'review',
  summary: 'Read review work: what waits for your review, a drawing’s review round, its meeting and minutes',
  description:
    '`view`: `queue` the versions waiting for the person’s review decision (Freigabe, Prüfung) across projects, or ' +
    'sent by them (`query.role`); `round` the newest review round on a drawing (`params.id`, a document id): who ' +
    'reviews, drafts, responds or follows, their responses, the due day; `meeting` the review meeting (Besprechung) ' +
    'running on a drawing and its past minutes, `meeting-proposal` the sheets and people a new one would walk; ' +
    '`minutes-draft` the minutes (Protokoll) the ended meeting would keep, `minutes` kept minutes (`params.minutesId` ' +
    'from `meeting`), `minutes-bcf` them as BCF. Act with review-change; the BIM check register is bim-check-get. ' +
    ONE_ACT,
  discriminator: 'view',
  variants: {
    queue: route(REVIEW_GET.queue),
    round: route(REVIEW_GET.round),
    meeting: route(REVIEW_GET.meeting),
    'meeting-proposal': route(REVIEW_GET['meeting-proposal']),
    'minutes-draft': route(REVIEW_GET['minutes-draft']),
    minutes: route(REVIEW_GET.minutes),
    'minutes-bcf': route(REVIEW_GET['minutes-bcf']),
  },
})

export const reviewChange = mergeOperations({
  name: 'review-change',
  domain: 'review',
  summary: 'Run a review: start or close a round, respond to a revision, hold a meeting and record decisions, keep minutes',
  description:
    '`act` on a drawing (`params.id`, a document id): `start` opens a review round with the people taking part ' +
    '(ids from project-member-list, guests from review-guest-link-list) and a due day; `change` sets the due day, ' +
    'note or people, or closes the round; `respond` gives the response the round owes from the person ' +
    '(`no_comments`, `comments_proceed`, `comments_revise`); `meeting-start` starts a meeting (Besprechung) that ' +
    'walks the open items, `meeting-change` sets who is present or ends it, `meeting-record` records what it ' +
    'decided on an item; `minutes-save` keeps the ended meeting’s minutes (Protokoll) and can send them. Read the ' +
    'state with review-get. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    start: route(REVIEW_CHANGE.start),
    change: route(REVIEW_CHANGE.change),
    respond: route(REVIEW_CHANGE.respond),
    'meeting-start': route(REVIEW_CHANGE['meeting-start']),
    'meeting-change': route(REVIEW_CHANGE['meeting-change']),
    'meeting-record': route(REVIEW_CHANGE['meeting-record']),
    'minutes-save': route(REVIEW_CHANGE['minutes-save']),
  },
})

export const bimCheckGet = mergeOperations({
  name: 'bim-check-get',
  domain: 'bim',
  summary: 'Read the BIM check register: the verdicts people recorded on a project’s building rules, or its BCF export',
  description:
    'The check register of a project’s building models (`params.id`, a project id). `view`: `list` (the default) ' +
    'the verdicts people recorded on the project’s building rules, which rule, which model revision, who; `export` ' +
    'the whole check register of one model as a BCF archive, a topic per finding. Confirm or withdraw a verdict with ' +
    'bim-check-change. ' +
    ONE_ACT,
  discriminator: 'view',
  defaultValue: 'list',
  variants: {
    list: route(BIM_CHECK_GET.list),
    export: route(BIM_CHECK_GET.export),
  },
})

export const bimCheckChange = mergeOperations({
  name: 'bim-check-change',
  domain: 'bim',
  summary: 'Confirm a building rule as met for a model revision, or withdraw that confirmation',
  description:
    'A person’s verdict on a building rule of a project (`params.id`, a project id). `act`: `confirm` records that ' +
    'the person judged the rule satisfied for a model revision; `withdraw` takes that back. Read the register with ' +
    'bim-check-get. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    confirm: route(BIM_CHECK_CHANGE.confirm),
    withdraw: route(BIM_CHECK_CHANGE.withdraw),
  },
})

export const drawingChange = mergeOperations({
  name: 'drawing-change',
  domain: 'review',
  summary: 'Work on the rooms of a PDF drawing: read and keep rooms, correct a room or revert its correction',
  description:
    'Changes the rooms (Räume) kept on the current version of a PDF drawing (`params.id`, a document id). `act`: ' +
    '`rooms-read` reads one page’s rooms once and keeps them; `rooms-keep` keeps rooms a measurement detected, each ' +
    'a polygon with its area; `room-correct` redraws a room’s outline (`params.roomId` from document-rooms-list), ' +
    '`room-revert` undoes its latest correction. The scale (Maßstab) of a drawing: drawing-calibration-change. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    'rooms-read': route(DRAWING_CHANGE['rooms-read']),
    'rooms-keep': route(DRAWING_CHANGE['rooms-keep']),
    'room-correct': route(DRAWING_CHANGE['room-correct']),
    'room-revert': route(DRAWING_CHANGE['room-revert']),
  },
})

export const drawingCalibrationChange = mergeOperations({
  name: 'drawing-calibration-change',
  domain: 'review',
  summary: 'Set or withdraw the scale calibration (Maßstab) of a PDF drawing',
  description:
    'The scale (Maßstab) of a region of a page of a PDF drawing (`params.id`, a document id). `act`: `set` ' +
    'calibrates it from two points and the true length between them in metres; `withdraw` withdraws a calibration. ' +
    'Rooms on the drawing: drawing-change. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    set: route(DRAWING_CALIBRATION_CHANGE.set),
    withdraw: route(DRAWING_CALIBRATION_CHANGE.withdraw),
  },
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
