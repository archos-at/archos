'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readProjectIssue, replyToProjectIssue, updateProjectIssue } from '@/lib/project-issues/client'
import type { ProjectIssueDetail } from '@/lib/project-issues/wire'
import type { InboxItemView } from '@/lib/inbox/types'
import { OUTLIVES_THE_PAGE } from './use-mark-answer'

export interface InboxIssueClient {
  read: typeof readProjectIssue
  reply: typeof replyToProjectIssue
  update: typeof updateProjectIssue
}

export const ISSUE_CLIENT: InboxIssueClient = {
  read: readProjectIssue,
  reply: replyToProjectIssue,
  update: (projectId, issueId, input) => updateProjectIssue(projectId, issueId, input, { run: OUTLIVES_THE_PAGE }),
}

const ABOUT_AN_ISSUE: ReadonlySet<string> = new Set(['annotation.assigned_to_you', 'annotation.activity'])

/** The open point from a chat this entry is about. One on a document is a mark instead. */
export function issueOf(item: InboxItemView): { projectId: string; issueId: string } | null {
  if (!ABOUT_AN_ISSUE.has(item.type) || item.resourceType !== 'project' || !item.anchorId || !item.href) return null
  if (item.state === 'inert') return null
  return { projectId: item.resourceId, issueId: item.anchorId }
}

export interface InboxIssue {
  detail: ProjectIssueDetail | null
  failed: boolean
  reply: (body: string) => Promise<void>
}

export function useInboxIssue(item: InboxItemView, client: InboxIssueClient): InboxIssue {
  const target = issueOf(item)
  const projectId = target?.projectId ?? null
  const issueId = target?.issueId ?? null
  const [detail, setDetail] = useState<ProjectIssueDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef(client)
  latest.current = client

  useEffect(() => {
    setDetail(null)
    setFailed(false)
    if (!projectId || !issueId) return
    let live = true
    latest.current.read(projectId, issueId).then(
      (found) => live && setDetail(found),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [projectId, issueId])

  const reply = useCallback(
    async (body: string): Promise<void> => {
      if (!projectId || !issueId) return
      const sent = await latest.current.reply(projectId, issueId, body.trim())
      setDetail((shown) => shown && { ...shown, replies: [...shown.replies, sent] })
    },
    [projectId, issueId]
  )
  return { detail, failed, reply }
}
