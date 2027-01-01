'use client'
import { type FC, memo } from 'react'
import { ArrowDown, Check, CloudOff, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { THREAD_COLUMN, THREAD_GUTTER, THREAD_SCROLL } from '@/components/ui/thread-column'
import { PRESSABLE } from '@/components/ui/press'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useConnectionRestoring } from '@/features/chat/connection-restoring'
import { useUnsavedNote } from '@/features/chat/unsaved-chat'
import { ViewAskProvider } from '@/features/chat/view-ask'
import { MentionPeopleProvider } from '@/features/collaboration/context/mention-people'
import { TypingPresence } from '@/features/collaboration/components/TypingPresence'
import {
  AnimatePresence,
  motion,
  motionInstant,
  motionQuick,
  motionSnap,
} from '@/components/motion'
import { PresentChips } from '@/components/motion/presence-list'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { MessageListSkeleton } from './chat-area/chat-area-states'
import { useChatAreaController } from './chat-area/use-chat-area-controller'
import type { ChatAreaProps } from './chat-area/use-chat-area-controller'
import { ChatMessageList } from './chat-area/chat-message-list'
import { LIST_END_RESERVE } from './chat-area/chat-area-helpers'

export const ChatArea: FC<ChatAreaProps> = memo(function ChatArea(props) {
  const controller = useChatAreaController(props)
  const tChat = useTranslations(chatCopy)
  const restoring = useConnectionRestoring(controller.currentConversation?.id)
  const unsaved = useUnsavedNote(controller.currentConversation?.id)
  const connectionNote =
    restoring && controller.connectionNote !== 'lost' ? 'restoring' : (controller.connectionNote ?? unsaved)
  const connectionText =
    connectionNote === 'restored'
      ? controller.t('chatArea.connection.restored')
      : connectionNote === 'restoring'
        ? tChat('connection.restoring')
        : connectionNote === 'lost'
          ? controller.t('chatArea.connection.lost')
          : connectionNote === 'waiting' || connectionNote === 'lost-message'
            ? tChat(connectionNote === 'waiting' ? 'connection.unsaved' : 'connection.messageLost')
            : ''

  return (
    <MentionPeopleProvider
      participants={controller.participants}
      currentUserId={controller.currentUserId}
      agentName={controller.tCollaboration('mentions.picker.agentName')}
      enabled={controller.shared}
    >
      {/* Non-scrolling wrapper: anchors the floating "scroll to latest" button so
          it stays pinned to the viewport instead of scrolling away with content. */}
      <div className="group/thread relative flex min-h-0 flex-1 flex-col">
        <div
          ref={controller.scrollContainerRef}
          onScroll={controller.handleScroll}
          className={THREAD_SCROLL}
          style={LIST_END_RESERVE}
          role="region"
          tabIndex={0}
          aria-label={controller.t('chatArea.ariaMessages')}
        >
          {/* Access revoked while viewing: the fallback shows the local copy, so
              without this the thread simply freezes with no explanation. */}
          {controller.accessLost && (
            <div
              role="status"
              className={cn(THREAD_COLUMN, THREAD_GUTTER, 'text-muted-foreground mt-3 text-sm')}
            >
              {controller.tCollaboration('thread.accessLost')}
            </div>
          )}
          {/* Loading skeleton (C5): the persisted thread hasn't rehydrated yet,
              or the open thread's messages are on their way (`showSkeleton`).
              A lightweight grey-bubble placeholder — never a flash of the
              WelcomeState for a reader whose conversation is about to load in.
              The same holds for a first-time RECIPIENT of a shared thread: the
              conversation is materialised empty and the server history lands a
              moment later.

              It leaves as the list arrives, the two overlapping: the skeleton fades on the exit easing while the list fades in over
              it, so the swap is a cross-fade, not a cut. */}
          <AnimatePresence initial={false}>
            {controller.showSkeleton && (
              <motion.div
                key="skeleton"
                data-testid="thread-skeleton-overlay"
                className="pointer-events-none absolute inset-0 flex flex-col"
                exit={{ opacity: 0, transition: controller.rowLeave }}
              >
                <MessageListSkeleton />
              </motion.div>
            )}
          </AnimatePresence>
          <ViewAskProvider conversationId={controller.currentConversation?.id}>
            <ChatMessageList controller={controller} />
          </ViewAskProvider>
        </div>

        {/* The status dock stands in the gap the list always keeps above the composer,
            out of the thread's flow, so nothing in it moves the thread. */}
        <div
          className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pointer-events-none absolute inset-x-0 z-10 flex items-end')}
          style={{ bottom: 'calc(var(--composer-h, 11rem) + 0.125rem)' }}
          data-testid="thread-status-dock"
        >
          <AnimatePresence initial={false} mode="popLayout">
            {connectionNote ? (
              <motion.div
                key={connectionNote}
                data-slot={unsaved && connectionNote === unsaved ? 'unsaved-note' : undefined}
                className="bg-background/85 text-muted-foreground flex h-6 items-center gap-1.5 rounded-control px-2 text-xs"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: controller.rowEnter }}
                exit={{ opacity: 0, transition: controller.rowLeave }}
              >
                {connectionNote === 'restored' ? (
                  <Check className="text-success size-3.5" aria-hidden="true" />
                ) : unsaved && connectionNote === unsaved ? (
                  <CloudOff className="text-warning size-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="size-3.5" aria-hidden="true" />
                )}
                {connectionText}
              </motion.div>
            ) : (
              controller.shared &&
              controller.typists.length > 0 && (
                <motion.div
                  key="typing"
                  className="bg-background/85 rounded-control px-2"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: controller.rowEnter }}
                  exit={{ opacity: 0, transition: controller.rowLeave }}
                >
                  {/* A colleague at a keyboard. Distinct vocabulary from the
                      agent's banner (see TypingPresence), and independent of it:
                      somebody may well start writing while the agent is answering. */}
                  <TypingPresence typists={controller.typists} className="py-0" />
                </motion.div>
              )
            )}
          </AnimatePresence>
          {/* Said once per change, politely; mounted for the thread's life so
              a change is announced (a region that mounts with its text is not).
              A live region, not a `status` role: it says nothing about the
              thread's content and must not read as one of its messages. */}
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {connectionText}
          </span>
        </div>

        {/* Above the status dock while it speaks; on a phone at the trailing edge, where a right thumb rests. */}
        <AnimatePresence>
          {controller.showScrollButton && (
            <motion.div
              className={cn(
                'pointer-events-none absolute inset-x-0 z-10 flex justify-center max-sm:justify-end max-sm:pr-[max(1rem,env(safe-area-inset-right))] max-sm:pl-[max(1rem,env(safe-area-inset-left))]',
                connectionNote || (controller.shared && controller.typists.length > 0)
                  ? 'bottom-[calc(var(--composer-h,11rem)+2.25rem)]'
                  : 'bottom-[calc(var(--composer-h,11rem)+1rem)] max-sm:bottom-[calc(var(--composer-h,11rem)+0.25rem)]',
                'duration-quick transition-[visibility] motion-reduce:transition-none',
                controller.scrollButtonInTheWay && 'invisible'
              )}
              data-testid="chat-scroll-to-latest-dock"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: 6,
                transition: controller.prefersReducedMotion ? motionInstant : motionSnap,
              }}
              transition={controller.prefersReducedMotion ? motionInstant : motionQuick}
            >
              <div className="relative">
                <span
                  aria-hidden="true"
                  data-testid="chat-scroll-to-latest-halo"
                  className="bg-background/70 pointer-events-none absolute top-1/2 left-1/2 size-16 -translate-x-1/2 -translate-y-1/2 backdrop-blur-[2px] [mask-image:radial-gradient(closest-side,#000_55%,transparent)]"
                />
                <button ref={controller.scrollButtonRef} data-attr="chat-scroll-to-latest"
                  type="button"
                  onClick={controller.handleScrollToLatest}
                  aria-label={
                    controller.scrollButtonNote
                      ? `${controller.t(`chatArea.${controller.scrollButtonNote}`)}. ${controller.t('chatArea.scrollToLatest')}`
                      : controller.t('chatArea.scrollToLatest')
                  }
                  className={cn(
                    PRESSABLE,
                    FOCUS_RING,
                    'bg-popover text-muted-foreground hover:text-foreground touch-target pointer-events-auto relative flex h-9 min-w-9 items-center justify-center rounded-control px-2.5 text-xs font-medium shadow-md'
                  )}
                >
                  <PresentChips>
                    {controller.scrollButtonNote && (
                      <span key={controller.scrollButtonNote} className="pr-1.5 whitespace-nowrap">
                        {controller.t(`chatArea.${controller.scrollButtonNote}`)}
                      </span>
                    )}
                  </PresentChips>
                  <ArrowDown className="size-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MentionPeopleProvider>
  )
})
