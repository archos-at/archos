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
const DOCUMENT_REVISION_GET = MERGED_ROUTES['document-revision-get']
const DOCUMENT_REVISION_CHANGE = MERGED_ROUTES['document-revision-change']
const ISSUE_GET = MERGED_ROUTES['issue-get']
const ISSUE_CHANGE = MERGED_ROUTES['issue-change']
const ISSUE_COMMENT_CHANGE = MERGED_ROUTES['issue-comment-change']
const REVIEW_GET = MERGED_ROUTES['review-get']
const REVIEW_CHANGE = MERGED_ROUTES['review-change']
const DRAWING_CHANGE = MERGED_ROUTES['drawing-change']

const ONE_ACT = 'describe-operation with `variant` shows one value’s input.'

export const documentVersionGet = mergeOperations({
  name: 'document-version-get',
  domain: 'review',
  summary: 'Read a document’s versions (Freigabe): the list, one, its text, or two side by side',
  description:
    'The versions of one document (`params.id`, a document id) on their way through approval (Freigabe): drafts, ' +
    'versions in review, the published one and those it superseded. `view`: `list` every version with state, author ' +
    'and content hash, where a `versionId` comes from; `one` (the default) a version’s state, reviewers, decisions ' +
    'and `contentHash`, the `ifMatch` of every edit and decision (`params.versionId`); `content` a version’s full text; ' +
    '`diff` two versions side by side (`query.from`, `query.to`). Act on a version with document-version-change. The ' +
    'successive uploaded revisions (Fassungen) of a sheet are document-revision-get. ' +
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
  summary: 'Draft, edit, submit, approve, reject, publish or discard a document version (Freigabe)',
  description:
    'Moves a version of a document (`params.id`; `params.versionId` from document-version-get) through drafting and ' +
    'approval (Freigabe). `act`: `fork` starts a draft from the published version (no versionId); `restore` starts ' +
    'one from an older signed-off version; `edit` replaces a draft’s whole text; `submit` sends a draft to review, ' +
    'asking for approval (reviewers from people-list `of: reviewers`); `withdraw` takes it back out of review; `approve`, `reject` and ' +
    '`request-changes` decide a version in review, the last two with a `comment`; `publish` files a draft as the ' +
    'current version; `discard` drops a draft nobody will sign off. Edits and decisions carry `ifMatch`, the ' +
    '`contentHash` last read; a mismatch is 409. A 409 `stale_draft` means a newer version exists: ask the person. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    fork: route(DOCUMENT_VERSION_CHANGE.fork),
    restore: route(DOCUMENT_VERSION_CHANGE.restore),
    edit: route(DOCUMENT_VERSION_CHANGE.edit),
    submit: route(DOCUMENT_VERSION_CHANGE.submit),
    withdraw: route(DOCUMENT_VERSION_CHANGE.withdraw),
    approve: route(DOCUMENT_VERSION_CHANGE.approve),
    reject: route(DOCUMENT_VERSION_CHANGE.reject),
    'request-changes': route(DOCUMENT_VERSION_CHANGE['request-changes']),
    publish: route(DOCUMENT_VERSION_CHANGE.publish),
    discard: route(DOCUMENT_VERSION_CHANGE.discard),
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
  summary: 'Read issues (Anmerkungen, open points) of a document or project: lists, one with its thread, exports, site photo checks',
  description:
    'Issues are the annotations (Anmerkungen, marks, findings, open points) on the pages of a document or on a ' +
    'building model, each with a thread of replies. `view`: `list` (the default) every issue on one document ' +
    '(`params.id`, a document id) with place, status, assignee, replies and proposals; `project-list` a project’s ' +
    'open points across its documents (`params.id`, a project id; filter by status, assignee, due; paged by ' +
    '`cursor`); `one` one issue with its thread (`params.annotationId` from a list); `photo` a photo on an issue or ' +
    'reply; `viewpoint` and `viewpoint-snapshot` the camera and picture a model mark was set in; `export` a ' +
    'document’s issues as a PDF, Word or Markdown file, `project-export` a project’s open points the same way, `bcf` ' +
    'downloads a model’s marks as a BCF file; `recheck` what became of an older revision’s open marks on this one (`body.older`); ' +
    '`site-photo-check` which marks a site photo was found to show; `answer-draft` drafts the issue an answer in a ' +
    'conversation would set (`params.id`, the conversation). Write issues with issue-change, their threads with ' +
    'issue-comment-change. ' +
    ONE_ACT,
  discriminator: 'view',
  defaultValue: 'list',
  variants: {
    list: route(ISSUE_GET.list),
    'project-list': route(ISSUE_GET['project-list']),
    one: route(ISSUE_GET.one),
    photo: route(ISSUE_GET.photo),
    viewpoint: route(ISSUE_GET.viewpoint),
    'viewpoint-snapshot': route(ISSUE_GET['viewpoint-snapshot']),
    export: route(ISSUE_GET.export),
    'project-export': route(ISSUE_GET['project-export']),
    bcf: route(ISSUE_GET.bcf),
    recheck: route(ISSUE_GET.recheck),
    'site-photo-check': route(ISSUE_GET['site-photo-check']),
    'answer-draft': route(ISSUE_GET['answer-draft']),
    'unread-anchors': route(ISSUE_GET['unread-anchors']),
  },
})

export const issueChange = mergeOperations({
  name: 'issue-change',
  domain: 'review',
  summary: 'Set, change, resolve, set aside, remind, hand back or delete issues (Anmerkungen); BCF import; site photos',
  description:
    'Writes issues (annotations, Anmerkungen) on a document (`params.id`, a document id; `params.annotationId` from ' +
    'issue-get). `act`: `create` places one on a page position or text range, a check’s result as a `finding` ' +
    'with its `basis`; `create-many` up to 200 at once, all or none; `update` rewords, assigns, dates, resolves or ' +
    'dismisses one, or carries it to the current revision; `delete` deletes your own for good; `set-aside` closes a ' +
    'finding with a reason so later checks do not raise it again, `set-aside-undo` takes that back; `remind` nudges ' +
    'whoever holds an item; `send-done` hands the items you marked done to `body.to` to check; `import-bcf` brings ' +
    'the topics of a BCF file onto a building model; `site-photo-check` asks which open marks a site photo shows, ' +
    '`site-photo-decide` closes a mark it shows fixed or says not yet, only on the person’s word; `from-answer` ' +
    'sets a conversation’s answer as an issue (`params.id`, the conversation), the person’s own step. Replies and ' +
    'photos: issue-comment-change. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    create: route(ISSUE_CHANGE.create),
    'create-many': route(ISSUE_CHANGE['create-many']),
    update: route(ISSUE_CHANGE.update),
    delete: route(ISSUE_CHANGE.delete),
    'set-aside': route(ISSUE_CHANGE['set-aside']),
    'set-aside-undo': route(ISSUE_CHANGE['set-aside-undo']),
    remind: route(ISSUE_CHANGE.remind),
    'send-done': route(ISSUE_CHANGE['send-done']),
    'import-bcf': route(ISSUE_CHANGE['import-bcf']),
    'site-photo-check': route(ISSUE_CHANGE['site-photo-check']),
    'site-photo-decide': route(ISSUE_CHANGE['site-photo-decide']),
    'from-answer': route(ISSUE_CHANGE['from-answer']),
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
  summary: 'Read review work: the review queue, a drawing’s review round, meeting and minutes, the BIM check register',
  description:
    '`view`: `queue` the versions waiting for the person’s review decision (Freigabe, Prüfung) across projects, or ' +
    'sent by them (`query.role`); `round` the newest review round on a drawing (`params.id`, a document id): who ' +
    'reviews, drafts, responds or follows, their responses, the due day; `meeting` the review meeting (Besprechung) ' +
    'running on a drawing and its past minutes, `meeting-proposal` the sheets and people a new one would walk; ' +
    '`minutes-draft` the minutes (Protokoll) the ended meeting would keep, `minutes` kept minutes (`params.minutesId` ' +
    'from `meeting`), `minutes-bcf` them as BCF; `bim-checks` the verdicts people recorded on a project’s building rules ' +
    '(`params.id`, a project id), `bim-checks-export` exports the whole check register of one model as a BCF archive. Act ' +
    'with review-change. ' +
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
    'bim-checks': route(REVIEW_GET['bim-checks']),
    'bim-checks-export': route(REVIEW_GET['bim-checks-export']),
  },
})

export const reviewChange = mergeOperations({
  name: 'review-change',
  domain: 'review',
  summary: 'Run a review: start or close a round, respond, hold a meeting and record decisions, keep minutes, confirm a BIM rule',
  description:
    '`act` on a drawing (`params.id`, a document id): `start` opens a review round with the people taking part ' +
    '(ids from people-list `of: project-members`, guests from people-list `of: review-guests`) and a due day; `change` sets the due day, ' +
    'note or people, or closes the round; `respond` gives the response the round owes from the person ' +
    '(`no_comments`, `comments_proceed`, `comments_revise`); `meeting-start` starts a meeting (Besprechung) that ' +
    'walks the open items, `meeting-change` sets who is present or ends it, `meeting-record` records what it ' +
    'decided on an item; `minutes-save` keeps the ended meeting’s minutes (Protokoll) and can send them. On a ' +
    'project (`params.id`, a project id): `bim-check-confirm` records that the person judged a building rule satisfied ' +
    'for a model revision, `bim-check-withdraw` takes that back. Read the state with review-get. ' +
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
    'bim-check-confirm': route(REVIEW_CHANGE['bim-check-confirm']),
    'bim-check-withdraw': route(REVIEW_CHANGE['bim-check-withdraw']),
  },
})

export const drawingChange = mergeOperations({
  name: 'drawing-change',
  domain: 'review',
  summary: 'Work on a PDF drawing: read and keep rooms, correct or revert a room, set or withdraw a scale calibration',
  description:
    'Changes what is kept on the current version of a PDF drawing (`params.id`, a document id). `act`: ' +
    '`rooms-read` reads one page’s rooms (Räume) once and keeps them; `rooms-keep` keeps rooms a measurement ' +
    'detected, each a polygon with its area; `room-correct` redraws a room’s outline (`params.roomId` from ' +
    'document-rooms-list), `room-revert` undoes its latest correction; `calibrate` sets the scale (Maßstab) of a ' +
    'region of a page from two points and the true length between them in metres, `calibration-withdraw` withdraws ' +
    'one. ' +
    ONE_ACT,
  discriminator: 'act',
  variants: {
    'rooms-read': route(DRAWING_CHANGE['rooms-read']),
    'rooms-keep': route(DRAWING_CHANGE['rooms-keep']),
    'room-correct': route(DRAWING_CHANGE['room-correct']),
    'room-revert': route(DRAWING_CHANGE['room-revert']),
    calibrate: route(DRAWING_CHANGE.calibrate),
    'calibration-withdraw': route(DRAWING_CHANGE['calibration-withdraw']),
  },
})

export const reviewMergedOperations = [
  documentVersionGet,
  documentVersionChange,
  documentRevisionGet,
  documentRevisionChange,
  issueGet,
  issueChange,
  issueCommentChange,
  reviewGet,
  reviewChange,
  drawingChange,
] as const
