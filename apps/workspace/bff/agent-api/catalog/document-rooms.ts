import { z } from 'zod'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import {
  exportRoomsQuerySchema,
  listRoomsQuerySchema,
  ROOM_LIST_MEDIA_TYPE,
  readRoomsRequestSchema,
  revertCorrectionRequestSchema,
  updateRoomRequestSchema,
} from '@/lib/document-rooms/wire'
import type { AgentOperation } from '../operation'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

const roomParams = documentParams.extend({
  roomId: z.string().describe('The room id, from document-rooms-list.'),
})

const correctionParams = roomParams.extend({
  correctionId: z.string().describe('The correction id, the room’s `correction.id` in document-rooms-list.'),
})

export const documentRoomOperations = [
  {
    name: 'document-rooms-list',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'List the rooms read on the pages of a PDF drawing',
    description:
      'The rooms read on the document’s current version, by page: number (`label`), `name`, outline `points` (page shares, ' +
      'origin top left), `measurement` with its interval, the printed stamp, `method` and, while in doubt, an `alternative` ' +
      'outline; a person’s correction overrides the outline. Unread pages are absent: read them with document-rooms-read. ' +
      'Paged by `cursor`. `stale`: the scale changed since the reading.',
    method: 'GET',
    path: '/api/documents/[id]/rooms',
    params: documentParams,
    query: listRoomsQuerySchema,
    load: () => import('@/app/api/documents/[id]/rooms/route'),
  },
  {
    name: 'document-rooms-export',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Export the rooms read on a PDF drawing as an Excel room list',
    description:
      'The rooms read on the document’s current version, or on one `page`, as an xlsx room list: per room its storey, page, ' +
      'number, name, area with the interval it lies in, the stamp printed in it and whether the area agrees with it within ' +
      'the stamp’s rounding, the scale, where the outline came from (a person’s correction named as such), the version and ' +
      'a status. The total sums the areas as shown; balconies, loggias and terraces have a total of their own, and the ' +
      'rooms of a page whose scale changed since it was read are marked out of date, without areas, and left out. Pages not ' +
      'read yet are left out; with none read the export is refused (409, reason `not-read`): read a page with ' +
      'document-rooms-read first.',
    method: 'GET',
    path: '/api/documents/[id]/rooms/export',
    params: documentParams,
    query: exportRoomsQuerySchema,
    binaryResponse: [ROOM_LIST_MEDIA_TYPE],
    load: () => import('@/app/api/documents/[id]/rooms/export/route'),
  },
  {
    name: 'document-rooms-read',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Read every room of a page of a PDF drawing',
    description:
      'Reads the rooms of one page of the current version once and keeps them; a page read answers what was read until its ' +
      'scale changes. People’s corrections are carried to a reading again. Returns the page as document-rooms-list does; ' +
      '`state` `scan` or `too_dense` comes with a `reason`.',
    method: 'POST',
    path: '/api/documents/[id]/rooms/read',
    params: documentParams,
    body: readRoomsRequestSchema,
    idempotent: true,
    examples: [{ params: { id: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e' }, body: { page: 1 } }],
    load: () => import('@/app/api/documents/[id]/rooms/read/route'),
  },
  {
    name: 'document-room-update',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Correct the outline of a room read on a PDF drawing',
    description:
      'Replaces a room’s outline with `points` (page shares) and measures it again. Send the `revision` you read as ' +
      '`expectedRevision`: a room changed since is refused (409, `room-changed`). Undo with document-room-correction-revert. ' +
      'Returns the room.',
    method: 'PATCH',
    path: '/api/documents/[id]/rooms/[roomId]',
    params: roomParams,
    body: updateRoomRequestSchema,
    load: () => import('@/app/api/documents/[id]/rooms/[roomId]/route'),
  },
  {
    name: 'document-room-correction-revert',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'Undo the latest correction of a room on a PDF drawing',
    description:
      'Undoes the room’s latest correction (its `correction.id` in document-rooms-list), showing the one before or the outline ' +
      'as read. Only the latest can be undone (409, `not-latest`); with `expectedRevision`, a room changed since is refused ' +
      '(409, `room-changed`). Returns the room.',
    method: 'POST',
    path: '/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert',
    params: correctionParams,
    body: revertCorrectionRequestSchema,
    load: () => import('@/app/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert/route'),
  },
] as const satisfies readonly AgentOperation[]
