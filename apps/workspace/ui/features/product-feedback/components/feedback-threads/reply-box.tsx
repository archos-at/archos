'use client'

import type { JSX } from 'react'
import * as React from 'react'
import { SendHorizontal } from 'lucide-react'

import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { RichTextEditor, type RichTextImageRefusal } from '@/components/ui/rich-text-editor'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { feedbackCopy } from '@/i18n/namespaces/feedback'
import { uploadFeedbackImage, type ReplyToFeedbackResult } from '@/lib/product-feedback/client'
import {
  PRODUCT_FEEDBACK_IMAGE_ACCEPT,
  PRODUCT_FEEDBACK_IMAGE_BYTES_MAX,
  PRODUCT_FEEDBACK_IMAGES_MAX,
  PRODUCT_FEEDBACK_MESSAGE_MAX,
} from '@/lib/product-feedback/types'

export function FeedbackReplyBox({
  autoFocus,
  onReply,
}: {
  autoFocus: boolean
  onReply: (message: string) => Promise<ReplyToFeedbackResult>
}): JSX.Element {
  const t = useTranslations(feedbackCopy)
  const [draft, setDraft] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [note, setNote] = React.useState<string | null>(null)
  const [imagesUploading, setImagesUploading] = React.useState(false)
  const body = draft.trim()
  const tooLong = draft.length > PRODUCT_FEEDBACK_MESSAGE_MAX

  async function send(): Promise<void> {
    if (sending || !body || tooLong || imagesUploading) return
    setSending(true)
    setNote(null)
    const result = await onReply(body)
    setSending(false)
    if (result.ok) {
      setDraft('')
      return
    }
    setNote(result.reason === 'rate-limited' ? t('threads.replyRateLimited') : t('threads.replyError'))
  }

  function refused(reason: RichTextImageRefusal): void {
    setNote(t(`dialog.images.${reason}`, { max: PRODUCT_FEEDBACK_IMAGES_MAX }))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <RichTextEditor
        value={draft}
        onChange={(next) => {
          setDraft(next)
          setNote(null)
        }}
        placeholder={t('threads.replyPlaceholder')}
        ariaLabel={t('threads.replyPlaceholder')}
        disabled={sending}
        autoFocus={autoFocus}
        invalid={tooLong}
        className="max-h-[40dvh]"
        contentClassName="min-h-14 [&>div]:min-h-14"
        testId="feedback-reply-input"
        uploadImage={uploadFeedbackImage}
        acceptImages={PRODUCT_FEEDBACK_IMAGE_ACCEPT}
        maxImages={PRODUCT_FEEDBACK_IMAGES_MAX}
        maxImageBytes={PRODUCT_FEEDBACK_IMAGE_BYTES_MAX}
        onImageRefused={refused}
        onUploadingChange={setImagesUploading}
        onSubmitShortcut={() => void send()}
        trailing={
          <Button
            type="button"
            size="sm"
            onClick={() => void send()}
            onPointerDown={(event) => event.preventDefault()}
            disabled={sending || !body || tooLong || imagesUploading}
            title={imagesUploading ? t('dialog.imagesUploading') : undefined}
            data-testid="feedback-reply-send"
          >
            {sending ? <Spinner className="size-4" /> : <SendHorizontal aria-hidden className="size-4" />}
            {t('threads.replySend')}
          </Button>
        }
      />
      <Arrival>
        {note && (
          <p role="alert" className="text-destructive px-1 text-xs">
            {note}
          </p>
        )}
      </Arrival>
    </div>
  )
}
