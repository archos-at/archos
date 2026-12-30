'use client'

import { type FC, type ReactNode } from 'react'
import { Copy, PencilLine } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptGlyph } from '@/components/motion/swap'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { formatTime } from '@/shared/utils/format-time'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { MentionText } from '@/features/collaboration/components/MentionText'
import { MessageAuthor } from './MessageAuthor'

const COPY_BUTTON_CLASS = cn(
  'absolute right-2 top-2 pointer-coarse:right-1 pointer-coarse:top-0 rounded-[6px] bg-muted p-1.5 text-muted-foreground',
  'opacity-0 transition-[opacity,color,background-color,scale] [transition-duration:var(--motion-quick),var(--motion-quick),var(--motion-quick),var(--motion-snap)] ease-out group-hover:opacity-100 active:scale-[0.98] motion-reduce:active:scale-100',
  'focus-visible:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none',
  'inline-flex items-center justify-center pointer-coarse:size-11 pointer-coarse:bg-transparent pointer-coarse:p-0',
  'hover:bg-selected hover:text-foreground',
  'focus-visible:ring-2 focus-visible:ring-ring/50',
)

const ASK_AGAIN_CLASS = cn(
  'text-muted-foreground hover:text-foreground hover:bg-hover mt-1 inline-flex size-6 items-center justify-center rounded-control',
  'opacity-0 transition-opacity duration-quick ease-out group-hover/message:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transition-none',
  'pointer-coarse:-my-2 pointer-coarse:size-11 pointer-coarse:opacity-100'
)

export interface UserMessageAuthor {
  userId?: string | null
  name?: string | null
  avatarUrl?: string | null
  isYou?: boolean
}

export interface UserMessageProps {
  content: string
  timestamp?: Date | string
  author?: UserMessageAuthor
  grouped?: boolean
  mentions?: Array<{ targetId: string; display: string }>
  currentUserId?: string | null
  side?: 'end' | 'start'
  answerExcerpt?: string
  files?: ReactNode
  sentAutomatically?: boolean
  /** Puts the text back into the message box; offered on the person's own questions. */
  onAskAgain?: () => void
}

export const UserMessage: FC<UserMessageProps> = ({
  content,
  timestamp,
  author,
  grouped = false,
  mentions,
  currentUserId,
  side,
  answerExcerpt,
  files,
  sentAutomatically = false,
  onAskAgain,
}) => {
  const t = useTranslations(chatCopy)
  const [copied, raiseCopied] = useTransientFlag()
  const { locale } = useLocale()

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(content)
      raiseCopied()
    } catch {
      toast.error(t('copyMessage.failed'))
    }
  }

  const text =
    mentions && mentions.length > 0 ? (
      <MentionText content={content} mentions={mentions} currentUserId={currentUserId} />
    ) : (
      <MarkdownRenderer content={content} compact keepLineBreaks />
    )
  const quoted = answerExcerpt ? (
    <>
      <blockquote
        className="text-muted-foreground mb-2 border-l-2 pl-2.5 text-xs leading-snug"
        data-testid="user-message-answer-excerpt"
      >
        <span className="sr-only">{t('answerExcerpt.inMessage')} </span>
        <span className="line-clamp-4 break-words whitespace-pre-line">{answerExcerpt}</span>
      </blockquote>
      {text}
    </>
  ) : (
    text
  )
  const body = (
    <>
      {files}
      {quoted}
    </>
  )

  const copyButton = (className: string): ReactNode => (
    <button data-attr="chat-copy-message"
      type="button"
      onClick={() => void handleCopyMessage()}
      aria-label={copied ? t('copyMessage.copied') : t('copyMessage.copy')}
      className={className}
    >
      <ReceiptGlyph done={copied} checkClassName="size-4">
        <Copy className="size-4" aria-hidden="true" />
      </ReceiptGlyph>
    </button>
  )

  const askAgainButton = onAskAgain && (
    <button
      data-attr="chat-ask-again"
      data-testid="message-ask-again"
      type="button"
      onClick={onAskAgain}
      aria-label={t('askAgain')}
      title={t('askAgain')}
      className={ASK_AGAIN_CLASS}
    >
      <PencilLine className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
    </button>
  )

  if (!author) {
    return (
      <div className="group/message flex w-full flex-col items-end">
        {/* Three corners are the token radius; the 4px top-right is the
            bubble's tail-side notch — the one deliberate value, and what makes
            an input bubble identifiable at a glance. */}
        <div className="group relative w-[400px] max-w-full rounded-bubble rounded-tr-[4px] bg-card px-[14px] py-[11px] text-sm leading-[1.55] text-default shadow-xs pointer-coarse:pr-14">
          {/* Tells a screen reader whose turn this is. */}
          <span className="sr-only">{t('roles.input')}</span>
          {body}
          {copyButton(COPY_BUTTON_CLASS)}
        </div>

        <div className="mr-[14px] flex items-center gap-1">
          {askAgainButton}
          {timestamp && (
            <span className="text-subtle mt-1 text-xs">
              {sentAutomatically
                ? t('sentAutomatically', { time: formatTime(timestamp, locale) })
                : formatTime(timestamp, locale)}
            </span>
          )}
        </div>
      </div>
    )
  }

  const isYou = author.isYou === true
  const start = side === 'start'
  const twoParty = side !== undefined

  return (
    <div
      className={cn(
        'group/message flex w-full flex-col',
        start ? 'items-start' : 'items-end',
        grouped ? '-mt-2' : 'mt-1'
      )}
      data-shared-author={author.userId ?? 'unknown'}
      data-side={side ?? 'end'}
    >
      <MessageAuthor
        userId={author.userId}
        name={author.name}
        avatarUrl={author.avatarUrl}
        isYou={isYou}
        timestamp={timestamp}
        grouped={grouped}
        side={side ?? 'end'}
        className="mb-1.5"
      />

      <div
        className={cn(
          'group relative w-[400px] max-w-full rounded-bubble',
          'px-[14px] py-[11px] text-sm leading-[1.55] text-default shadow-xs',
          start ? 'rounded-tl-[4px] bg-muted' : 'rounded-tr-[4px] bg-card',
          twoParty && 'max-w-[85%]',
          start ? 'pointer-coarse:pl-14' : 'pointer-coarse:pr-14',
          grouped ? (start ? 'rounded-tl-lg' : 'rounded-tr-lg') : ''
        )}
      >
        {body}
        {copyButton(start ? cn(COPY_BUTTON_CLASS, 'right-auto left-2') : COPY_BUTTON_CLASS)}
      </div>

      {/* The header carries the time; a grouped follow-up has no header, so it
          keeps the timestamp under the bubble as an unattributed message does. */}
      {(askAgainButton || (grouped && timestamp)) && (
        <div className={cn('flex items-center gap-1', start ? 'ml-[14px]' : 'mr-[14px]')}>
          {askAgainButton}
          {grouped && timestamp && <span className="text-subtle mt-1 text-xs">{formatTime(timestamp, locale)}</span>}
        </div>
      )}
    </div>
  )
}
