import type {
  MailThreadEntryDetachBody,
  MailThreadEntryDetachResultView,
  MailThreadFollowBody,
  MailThreadFollowResultView,
  MailThreadUnfollowResultView,
} from '@/lib/mail-thread/mail-thread-wire'
import { enc, postJson, request } from './inbound-mail-client'

export { getMailThread, listMailThreads } from './inbound-mail-client'

const threadBase = (projectId: string, threadId: string) => `/api/projects/${enc(projectId)}/mail-threads/${enc(threadId)}`
const entryBase = (projectId: string, threadId: string, entryId: string) => `${threadBase(projectId, threadId)}/entries/${enc(entryId)}`

export function followMailThread(
  projectId: string,
  threadId: string,
  body: MailThreadFollowBody = {},
): Promise<MailThreadFollowResultView> {
  return request(`${threadBase(projectId, threadId)}/follow`, 'Failed to follow the mail thread', postJson(body))
}

export function unfollowMailThread(
  projectId: string,
  threadId: string,
  options: { userId?: string } = {},
): Promise<MailThreadUnfollowResultView> {
  const search = options.userId ? `?${new URLSearchParams({ userId: options.userId }).toString()}` : ''
  return request(`${threadBase(projectId, threadId)}/follow${search}`, 'Failed to end the follow', { method: 'DELETE' })
}

export function detachMailThreadEntry(
  projectId: string,
  threadId: string,
  entryId: string,
  body: MailThreadEntryDetachBody,
): Promise<MailThreadEntryDetachResultView> {
  return request(`${entryBase(projectId, threadId, entryId)}/detach`, 'Failed to detach the mail', postJson(body))
}

export function mailThreadEntryOriginalUrl(projectId: string, threadId: string, entryId: string): string {
  return `${entryBase(projectId, threadId, entryId)}/original`
}
