'use client'

import { useCallback, type FC } from 'react'
import { LazyHtmlView as HtmlView } from '@/features/html-views/lazy'
import { useChatStore } from '@/features/chat/store'
import { useSeenOnce } from '@/hooks/use-seen-once'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { draftFileName } from '@/lib/conversations/draft-media'
import { useDraftLife } from '../hooks/use-draft-life'
import {
  draftFileUrls,
  fetchConversationDraft,
  type DraftFileUrls,
} from '../lib/document-draft-preview'

export interface ViewDraftCardProps {
  title: string
  path: string
  version: number
  removed?: boolean | null
  urls?: DraftFileUrls
}

export const ViewDraftCard: FC<ViewDraftCardProps> = ({
  title,
  path,
  version,
  removed,
  urls: given,
}) => {
  const t = useTranslations(chatCopy)
  const conversationId = useChatStore((s) => s.currentConversation?.id ?? null)
  const life = useDraftLife({ path, version, removed })
  const [ref, seen] = useSeenOnce<HTMLElement>()
  const urls = given ?? (conversationId ? draftFileUrls(conversationId, path, version) : null)
  const loadSource = useCallback(
    () => fetchConversationDraft(conversationId ?? '', path).then((draft) => draft.content ?? ''),
    [conversationId, path]
  )

  if (life.removed || life.superseded || !urls) {
    const note = life.removed
      ? t('cards.viewDraft.removed')
      : life.superseded
        ? t('cards.viewDraft.revised')
        : null
    return note ? (
      <p
        className="card-caption text-muted-foreground"
        data-testid="view-draft"
        data-state={life.removed ? 'removed' : 'superseded'}
      >
        <span className="sr-only">{title}: </span>
        {note}
      </p>
    ) : null
  }

  return (
    <figure
      ref={ref}
      aria-label={title}
      className="m-0 min-h-20 min-w-0"
      data-testid="view-draft"
      data-state="live"
    >
      {seen && (
        <HtmlView
          title={title}
          source={{ src: urls.view }}
          loadSource={loadSource}
          download={{ href: urls.download, name: draftFileName(path) || title }}
        />
      )}
    </figure>
  )
}
