import { z } from 'zod'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { alignByPointsRequestSchema } from '@/lib/drawing-reviews/changes-wire'
import {
  noteChangesRequestSchema,
  reviewResponseRequestSchema,
  sendDoneRequestSchema,
  startReviewRequestSchema,
  updateReviewRequestSchema,
} from '@/lib/drawing-reviews/wire'
import type { AgentOperation } from '../operation'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

export const drawingReviewOperations = [
  {
    name: 'drawing-review-get',
    domain: 'review',
    summary: 'Read the review round of a drawing',
    description:
      'The newest round on this sheet, open or closed: who takes part in which `role` (`reviews`, `drafts`, `responds`, `follows`), ' +
      'their responses, the due day and note. `review` is null before the first round.',
    method: 'GET',
    path: '/api/documents/[id]/review',
    params: documentParams,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/review/route'),
  },
  {
    name: 'drawing-review-start',
    domain: 'review',
    summary: 'Start a review round on a drawing',
    description:
      'Opens a round on the current revision with the people taking part (ids from people-list `of: project-members`, or a guest from ' +
      'people-list `of: review-guests`) and an optional due day. Each is told. Refused while a round is open.',
    method: 'POST',
    path: '/api/documents/[id]/review',
    params: documentParams,
    body: startReviewRequestSchema,
    idempotent: false,
    feature: FEATURE_FLAGS.reviewInvites,
    load: () => import('@/app/api/documents/[id]/review/route'),
  },
  {
    name: 'drawing-review-change',
    domain: 'review',
    summary: 'Change or close the open review round',
    description: 'Sets the due day, the note or who takes part (the whole list), or `close: true` ends the round.',
    method: 'PATCH',
    path: '/api/documents/[id]/review',
    params: documentParams,
    body: updateReviewRequestSchema,
    load: () => import('@/app/api/documents/[id]/review/route'),
  },
  {
    name: 'drawing-review-respond',
    domain: 'review',
    summary: 'Give the person’s response to a revision',
    description:
      'The response a party who `responds` owes the round: `no_comments`, `comments_proceed` or `comments_revise`, with a note.',
    method: 'POST',
    personDecides: true,
    path: '/api/documents/[id]/review/response',
    params: documentParams,
    body: reviewResponseRequestSchema,
    load: () => import('@/app/api/documents/[id]/review/response/route'),
  },
  {
    name: 'annotation-remind',
    domain: 'review',
    summary: 'Remind whoever holds an item to move it',
    description: 'Tells the person the item waits on now. Refused when it waits on nobody else, or on a guest of the review, who has no inbox.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/[annotationId]/remind',
    params: documentParams.extend({ annotationId: z.string().describe('The issue (annotation) id, from issue-get.') }),
    idempotent: false,
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/remind/route'),
  },
  {
    name: 'annotation-send-done',
    domain: 'review',
    summary: 'Hand the items you marked done back for checking',
    description: 'Every item on this sheet you marked done and not yet sent goes to `to` (a person id) to check; `sent` lists them.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/send',
    params: documentParams,
    body: sendDoneRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/send/route'),
  },
  {
    name: 'revision-changes-get',
    domain: 'review',
    summary: 'List what changed on a drawing since the revision before',
    description:
      'How the current revision was compared with the one before, page by page: each comparison’s alignment, state, ' +
      '`olderPage` and what its title block `declared`, and the notes kept for a whole area or kind. `changes` lists each ' +
      'change once in `words`, with its `kind`, `guard`, its box on the newer and on the older page, and `inkBefore`: the ' +
      'older strokes it replaced, in ten-thousandths of the newer page. `status`: `reading` the new revision is still ' +
      'being read, `comparing` the comparison is queued or running (ask again after `askAgainInSeconds`), `compared`, ' +
      'or `none` when there is nothing to compare. A comparison’s `differences` counts every change it found on the page: ' +
      'those in `changes`, `leftOut` past the page’s limit, and `unlisted`, found by a comparison made before changes ' +
      'were kept one by one, which lists none.',
    method: 'GET',
    path: '/api/documents/[id]/review/changes',
    params: documentParams,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/review/changes/route'),
  },
  {
    name: 'revision-change-note',
    domain: 'review',
    summary: 'Note that you have seen changes on a drawing',
    description:
      'Notes the change items in `annotationIds` as seen. With `bulk`, a change in a guarded place is left in `needsALook`; ' +
      '`group` keeps a whole area or kind as one note.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/note',
    params: documentParams,
    body: noteChangesRequestSchema,
    load: () => import('@/app/api/documents/[id]/annotations/note/route'),
  },
  {
    name: 'revision-change-align',
    domain: 'review',
    summary: 'Align two revisions of a drawing by two points',
    description:
      'When the two revisions could not be laid over each other: two matching points on `page`, in each (0 to 1 of the page). ' +
      'The differences are found again in the background.',
    method: 'POST',
    path: '/api/documents/[id]/review/changes/align',
    params: documentParams,
    body: alignByPointsRequestSchema,
    load: () => import('@/app/api/documents/[id]/review/changes/align/route'),
  },
  {
    name: 'revision-compare-again',
    domain: 'review',
    summary: 'Compare a drawing with its earlier revision again',
    description:
      'When the comparison broke off, could not read a page, or never came: runs it again in the background. Refused with 409 ' +
      'when it ended with an answer or the drawing has no earlier revision. `queued` is false when a run is waiting already.',
    method: 'POST',
    path: '/api/documents/[id]/review/changes/again',
    params: documentParams,
    load: () => import('@/app/api/documents/[id]/review/changes/again/route'),
  },
] as const satisfies readonly AgentOperation[]
