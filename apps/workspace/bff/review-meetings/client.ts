import { json, request, type AnnotationFetch, type WriteOptions } from '@/lib/annotations/client'
import { z } from 'zod'
import {
  documentMeetingResponseSchema,
  meetingProposalSchema,
  meetingResponseSchema,
  minutesDraftResponseSchema,
  minutesResponseBodySchema,
  recordResponseSchema,
  type ChangeMeetingRequest,
  type DocumentMeetingResponse,
  type MeetingProposal,
  type MeetingRecordView,
  type MeetingView,
  type MinutesCopy,
  type MinutesDraftResponse,
  type MinutesRead,
  type RecordItemRequest,
  type SaveMinutesRequest,
  type StartMeetingRequest,
} from './wire'

const defaultFetch: AnnotationFetch = (path, init) => fetch(path, init)
const meetingPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/review/meeting`
const minutesPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/review/minutes`
const oneMeeting = (value: unknown) => meetingResponseSchema.parse(value).meeting

export const readMeeting = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<DocumentMeetingResponse> =>
  request(run, meetingPath(documentId), { method: 'GET' }, (value) => documentMeetingResponseSchema.parse(value))

export const readMeetingProposal = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<MeetingProposal> =>
  request(run, `${meetingPath(documentId)}/proposal`, { method: 'GET' }, (value) =>
    z.object({ proposal: meetingProposalSchema }).parse(value).proposal
  )

export const startMeeting = (documentId: string, input: StartMeetingRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<MeetingView> =>
  request(run, meetingPath(documentId), json('POST', input, peerId), oneMeeting)

export const changeMeeting = (documentId: string, input: ChangeMeetingRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<MeetingView> =>
  request(run, meetingPath(documentId), json('PATCH', input, peerId), oneMeeting)

export const recordItem = (documentId: string, input: RecordItemRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<MeetingRecordView> =>
  request(run, `${meetingPath(documentId)}/records`, json('POST', input, peerId), (value) => recordResponseSchema.parse(value).record)

export const minutesDraftHref = (documentId: string, copy: MinutesCopy = 'office'): string => `${minutesPath(documentId)}?copy=${copy}`

export const minutesHref = (documentId: string, minutesId: string, copy: MinutesCopy = 'office'): string =>
  `${minutesPath(documentId)}/${encodeURIComponent(minutesId)}?copy=${copy}`

export const minutesBcfHref = (documentId: string, minutesId: string): string =>
  `${minutesPath(documentId)}/${encodeURIComponent(minutesId)}/bcf`

export const readMinutesDraft = (documentId: string, copy: MinutesCopy = 'office', run: AnnotationFetch = defaultFetch): Promise<MinutesDraftResponse> =>
  request(run, minutesDraftHref(documentId, copy), { method: 'GET' }, (value) => minutesDraftResponseSchema.parse(value))

export const readMinutes = (documentId: string, minutesId: string, copy: MinutesCopy = 'office', run: AnnotationFetch = defaultFetch): Promise<MinutesRead> =>
  request(run, minutesHref(documentId, minutesId, copy), { method: 'GET' }, (value) => minutesResponseBodySchema.parse(value))

export const saveMinutes = (documentId: string, input: SaveMinutesRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<MinutesRead> =>
  request(run, minutesPath(documentId), json('POST', input, peerId), (value) => minutesResponseBodySchema.parse(value))
