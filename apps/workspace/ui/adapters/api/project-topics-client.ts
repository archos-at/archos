import type {
  ProjectTopicCreateInput,
  ProjectTopicPageView,
  ProjectTopicsView,
  ProjectTopicSplitInput,
  ProjectTopicUpdateInput,
  ProjectTopicView,
  TopicAgreementCreateInput,
  TopicAgreementRevokeInput,
  TopicMailTextView,
} from '@/lib/project-topics/project-topics-wire'
import { ApiRequestError } from './api-error'

const enc = encodeURIComponent
const topics = (projectId: string) => `/api/projects/${enc(projectId)}/topics`
const topic = (projectId: string, topicId: string) => `${topics(projectId)}/${enc(topicId)}`
const JSON_HEADERS = { 'Content-Type': 'application/json' }

async function send(url: string, fallback: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init)
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown; details?: { reason?: unknown } } | null
    const message = typeof body?.error === 'string' && body.error ? body.error : `${fallback}: ${response.status}`
    const reason = typeof body?.details?.reason === 'string' ? body.details.reason : null
    throw new ApiRequestError(message, response.status, reason, body?.details ?? null)
  }
  return response
}

const json = async <T>(url: string, fallback: string, init?: RequestInit): Promise<T> => (await (await send(url, fallback, init)).json()) as T

export function listProjectTopics(projectId: string, signal?: AbortSignal): Promise<ProjectTopicsView> {
  return json(topics(projectId), 'Failed to load the topics', { signal })
}

export function getProjectTopic(projectId: string, topicId: string, signal?: AbortSignal): Promise<ProjectTopicPageView> {
  return json(topic(projectId, topicId), 'Failed to load the topic', { signal })
}

export function createProjectTopic(projectId: string, body: ProjectTopicCreateInput): Promise<ProjectTopicView> {
  return json(topics(projectId), 'Failed to add the topic', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
}

export function updateProjectTopic(projectId: string, topicId: string, body: ProjectTopicUpdateInput): Promise<ProjectTopicView> {
  return json(topic(projectId, topicId), 'Failed to change the topic', { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body) })
}

export async function deleteProjectTopic(projectId: string, topicId: string): Promise<void> {
  await send(topic(projectId, topicId), 'Failed to delete the topic', { method: 'DELETE' })
}

export function mergeProjectTopic(projectId: string, topicId: string, into: string): Promise<ProjectTopicView> {
  return json(`${topic(projectId, topicId)}/merge`, 'Failed to merge the topics', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ into }),
  })
}

export function splitProjectTopic(projectId: string, topicId: string, body: ProjectTopicSplitInput): Promise<ProjectTopicView> {
  return json(`${topic(projectId, topicId)}/split`, 'Failed to split the topic', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
}

export type TopicLinkTarget = { kind: 'thread'; threadId: string } | { kind: 'mail'; entryId: string }

const linkUrl = (projectId: string, topicId: string, target: TopicLinkTarget): string =>
  target.kind === 'thread' ? `${topic(projectId, topicId)}/threads/${enc(target.threadId)}` : `${topic(projectId, topicId)}/mails/${enc(target.entryId)}`

export async function linkTopic(projectId: string, topicId: string, target: TopicLinkTarget): Promise<void> {
  await send(linkUrl(projectId, topicId, target), 'Failed to put the mail under the topic', { method: 'PUT' })
}

export async function unlinkTopic(projectId: string, topicId: string, target: TopicLinkTarget): Promise<void> {
  await send(linkUrl(projectId, topicId, target), 'Failed to take the mail from the topic', { method: 'DELETE' })
}

export function getTopicMailText(projectId: string, topicId: string, entryId: string, signal?: AbortSignal): Promise<TopicMailTextView> {
  return json(`${topic(projectId, topicId)}/mails/${enc(entryId)}`, 'Failed to load the mail', { signal })
}

const agreement = (projectId: string, topicId: string, agreementId: string) => `${topic(projectId, topicId)}/agreements/${enc(agreementId)}`

export async function markTopicAgreement(projectId: string, topicId: string, body: TopicAgreementCreateInput): Promise<void> {
  await send(`${topic(projectId, topicId)}/agreements`, 'Failed to keep the agreed state', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
}

export async function confirmTopicAgreement(projectId: string, topicId: string, agreementId: string): Promise<void> {
  await send(`${agreement(projectId, topicId, agreementId)}/confirm`, 'Failed to confirm the agreed state', { method: 'POST' })
}

export async function revokeTopicAgreement(projectId: string, topicId: string, agreementId: string, body: TopicAgreementRevokeInput): Promise<void> {
  await send(`${agreement(projectId, topicId, agreementId)}/revoke`, 'Failed to revoke the agreed state', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
}

export const topicPageHref = (projectId: string, topicId: string): string => `/app/projects/${enc(projectId)}/topics/${enc(topicId)}`
export const topicsHref = (projectId: string): string => `/app/projects/${enc(projectId)}/topics`
