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
  id: z.string().describe('The document id.'),
})

const roomParams = documentParams.extend({
  roomId: z.string().describe('From document-rooms-list.'),
})

const correctionParams = roomParams.extend({
  correctionId: z.string().describe('The room’s `correction.id` in document-rooms-list.'),
})

export const documentRoomOperations = [
  {
    name: 'document-rooms-list',
    feature: FEATURE_FLAGS.drawingMeasure,
    domain: 'review',
    summary: 'List the rooms read on the pages of a PDF drawing',
    description:
      'Rooms read on the current version, by page: `label`, `name`, outline `points` (page shares), `measurement` with ' +
      'its interval, stamp and `method`; a correction overrides the read. Unread pages are absent (document-rooms-read).',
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
      'The rooms read on the current version, or one `page`, as an xlsx room list with areas, stamps, storeys and totals ' +
      '(outdoor rooms apart, rooms of a changed scale left out). Refused while no page is read (409, `not-read`).',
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
      'Reads one page’s rooms once and keeps them, corrections carried; again only after a scale change, or for a failed ' +
      'page at its `retryAt` (`trigger: retry` reads it now). Returns the page as document-rooms-list does; `scan` or ' +
      '`too_dense` comes with a `reason`. Refuses `not-a-drawing` for a PDF whose reading found no drawing.',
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
    summary: 'Correct a room’s outline on a PDF drawing',
    description:
      'Redraws a room’s outline and measures it again; 409 if it changed since `expectedRevision`. Returns the room; ' +
      'undo with document-room-correction-revert.',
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
      'Undoes a room’s latest correction, back to the one before or the read outline. An older one is refused (409, ' +
      '`not-latest`), as is a room changed since `expectedRevision` (409, `room-changed`). Returns the room.',
    method: 'POST',
    path: '/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert',
    params: correctionParams,
    body: revertCorrectionRequestSchema,
    load: () => import('@/app/api/documents/[id]/rooms/[roomId]/corrections/[correctionId]/revert/route'),
  },
] as const satisfies readonly AgentOperation[]
