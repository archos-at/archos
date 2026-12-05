'use client'

import { useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { SHARED_WITH_ALL, type MarkMention } from '@/lib/annotations/types'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import { SendHeldBack } from '../composer'

export interface ShareMentioned {
  /** Who the item is shown to once every outsider mentioned in it is confirmed; throws `SendHeldBack` when the writer says no. */
  confirm: (mentions: readonly MarkMention[], sharedWith: readonly string[]) => Promise<string[]>
  dialog: ReactNode
}

export const outsidersNotShown = (mentions: readonly MarkMention[], sharedWith: readonly string[]): MarkMention[] =>
  sharedWith.includes(SHARED_WITH_ALL)
    ? []
    : [...new Map(mentions.filter((mention) => isGuestId(mention.targetId) && !sharedWith.includes(mention.targetId)).map((mention) => [mention.targetId, mention])).values()]

export function useShareMentioned(): ShareMentioned {
  const t = useTranslations(filesCopy)
  const [names, setNames] = useState<string | null>(null)
  const answer = useRef<((ok: boolean) => void) | null>(null)
  const settle = (ok: boolean) => {
    answer.current?.(ok)
    answer.current = null
    setNames(null)
  }

  const confirm = async (mentions: readonly MarkMention[], sharedWith: readonly string[]) => {
    const outside = outsidersNotShown(mentions, sharedWith)
    if (outside.length === 0) return [...sharedWith]
    const ok = await new Promise<boolean>((resolve) => {
      answer.current = resolve
      setNames(outside.map((mention) => mention.display).join(', '))
    })
    if (!ok) throw new SendHeldBack()
    return [...sharedWith, ...outside.map((mention) => mention.targetId)]
  }

  const dialog = (
    <ConfirmDialog
      open={names !== null}
      onOpenChange={(open) => !open && settle(false)}
      title={t('review.mentions.share.title', { names: names ?? '' })}
      description={t('review.mentions.share.body')}
      confirmLabel={t('review.mentions.share.confirm')}
      cancelLabel={t('annotations.cancel')}
      tone="default"
      confirmTestId="review-share-mentioned"
      onConfirm={() => settle(true)}
    />
  )

  return { confirm, dialog }
}
