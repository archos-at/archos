'use client'

import type { JSX } from 'react'
import { MessageCircleDashed } from 'lucide-react'
import { AnimatePresence, motion, motionQuick } from '@/components/motion'
import { Chip } from '@/components/ui/chip'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'

export function ChatTitleText({ title, conversationId }: { title: string; conversationId: string | null | undefined }): JSX.Element {
  const t = useTranslations(chatCopy)
  const temporary = useChatStore(
    (state) => Boolean(conversationId) && state.currentConversation?.id === conversationId && state.currentConversation?.temporary === true
  )
  return (
    <>
      {/* `hyphens-auto` (the page is `lang="de"`): a German compound breaks at a syllable, never mid-word. */}
      <span className="grid min-w-0" data-slot="chat-title-cell">
        <AnimatePresence initial={false}>
          <motion.span
            key={title}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionQuick}
            className="line-clamp-2 short:line-clamp-1 hyphens-auto short:hyphens-none break-words short:break-all [grid-area:1/1] sm:line-clamp-1"
          >
            {title}
          </motion.span>
        </AnimatePresence>
      </span>
      <Chip
        variant="muted"
        size="sm"
        className={cn(
          'ml-1.5 shrink-0 transition-opacity duration-quick ease-out motion-reduce:transition-none',
          temporary ? 'opacity-100' : 'ml-0 w-0 overflow-hidden border-0 px-0 opacity-0 sm:@max-sm/chat:hidden'
        )}
        title={temporary ? t('temporary.statement') : undefined}
        aria-hidden={temporary ? undefined : true}
        data-testid="chat-title-temporary"
        data-shown={temporary}
      >
        <MessageCircleDashed aria-hidden="true" />
        <span className="sr-only">{t('temporary.label')}</span>
      </Chip>
    </>
  )
}
