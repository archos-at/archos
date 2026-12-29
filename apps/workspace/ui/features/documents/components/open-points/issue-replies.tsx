'use client'

import { useCallback, useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { AGENT_KIND } from '@/lib/agent-kind'
import { MAX_ISSUE_BODY, type IssueReplyView } from '@/lib/project-issues/wire'
import { Composer } from '../review/composer'
import { Message } from '../review/thread-card/message'

export function IssueReplies({
  replies,
  onReply,
  onDraft,
}: {
  replies: readonly IssueReplyView[]
  onReply: ((body: string) => Promise<void>) | null
  onDraft: (body: string) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const noteDraft = useCallback(({ body }: { body: string }) => onDraft(body), [onDraft])
  const [openedWith] = useState(() => new Set(replies.map((reply) => reply.id)))
  if (replies.length === 0 && !onReply) return null
  return (
    <section aria-label={t('openPoints.issue.replies')} className="flex min-w-0 flex-col gap-4 border-t pt-4" data-testid="issue-replies">
      {replies.map((reply) => (
        <div key={reply.id} className={openedWith.has(reply.id) ? undefined : 'arrives'}>
          <Message
            authorKind={reply.byAgent ? AGENT_KIND : 'person'}
            name={reply.createdByName}
            userId={reply.createdBy}
            at={reply.createdAt}
            body={reply.body}
            viewerId={null}
          />
        </div>
      ))}
      {onReply && (
        <Composer
          testId="issue-reply"
          placeholder={t('review.replyPlaceholder')}
          submitLabel={t('review.send')}
          maxLength={MAX_ISSUE_BODY}
          onSubmit={(body) => onReply(body)}
          onDraftChange={noteDraft}
        />
      )}
    </section>
  )
}
