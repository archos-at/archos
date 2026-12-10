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
      'The rooms read on the document’s current version, by page: each with its number (`label`), `name`, outline `points` ' +
      '(shares of the page, origin top left), `measurement` with its interval, the stamp printed in it, `method` (`walls` or ' +
      '`weights`) and an `alternative` outline while the reading is in doubt; a person’s correction overrides the outline and ' +
      'names who made it. A page not read yet is absent: read it with document-rooms-read. Paged by `cursor`, `limit` pages at a time. `stale` says the scale changed ' +
      'since the reading. `canCorrect` says whether the caller may correct a room.',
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
      'Reads the rooms of one page of the document’s current version once and keeps them: a page already read answers what ' +
      'was read, unless the scale changed since or the last reading failed. A re-reading applies the corrections people made ' +
      'again to the rooms they belong to. Returns the page as document-rooms-list gives it; `state` is `scan` for a scanned ' +
      'page and `too_dense` for one with too much linework to read, each with its `reason`.',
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
      'Replaces the outline of one room (id from document-rooms-list) with `points`, shares of the page, and measures it again. ' +
      'Send the `revision` you read as `expectedRevision`: a room someone changed since is refused (409, reason `room-changed`). ' +
      'The correction is kept apart from the reading, so it can be undone with document-room-correction-revert. Returns the room.',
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
      'Undoes the room’s latest correction (id from its `correction` in document-rooms-list), so the room shows the correction ' +
      'before it or the outline as read. Only the latest one can be undone (409, reason `not-latest`); with `expectedRevision`, ' +
      'a room changed since is refused (409, reason `room-changed`). Returns the room.',
    method: 'POST',
    path: '/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert',
    params: correctionParams,
    body: revertCorrectionRequestSchema,
    load: () => import('@/app/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert/route'),
  },
] as const satisfies readonly AgentOperation[]
