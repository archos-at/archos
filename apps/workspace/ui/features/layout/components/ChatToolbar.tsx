'use client'

import {
  type FC,
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Building2, Lock, MoreHorizontal, PencilLine, Share2, SquarePen, Trash2, Users, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion, motionQuick } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { FIELD_FOCUS_RING } from '@/components/ui/focus-ring'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAuth } from '@/adapters/auth'
import { useChatStore } from '@/features/chat/store'
import { useConversationOnServer } from '@/features/chat/conversation-on-server'
import { ParticipantStrip } from '@/features/collaboration/components/ParticipantStrip'
import { ShareDialog } from '@/features/collaboration/components/ShareDialog'
import { useSharing } from '@/features/collaboration/hooks/use-sharing'
import { useFilePeekBesideChat } from '@/features/documents'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { researchCopy } from '@/i18n/namespaces/research'
import type { ResourceSharingState, ResourceVisibility } from '@/lib/sharing/types'
import { useHeaderHeight } from '../hooks/use-header-height'
import { ChatConnectionLine } from './ChatConnectionLine'
import { THREAD_COLUMN_INNER, THREAD_GUTTER } from '@/components/ui/thread-column'
import { ChatTitleText } from './chat-title-text'
import { DeleteSessionConfirmationModal } from './DeleteSessionConfirmationModal'
import { formatCalendarDate } from '@/lib/format'
import { PhonePlaceOfShell } from '@/components/shell/phone-floating-bar'


const foldedAway = (element: HTMLElement | null): boolean => element !== null && getComputedStyle(element).display === 'none'

const joins = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: motionQuick } as const

interface ChatToolbarProps {
  sessionTitle?: string
  onNewSession?: () => void
  onDeleteSession?: (sessionId: string) => void | Promise<void>
  isChatStarted?: boolean
  conversationId?: string | null
  isCollaborationEnabled?: boolean
  currentUserId?: string | null
  onHeightChange?: (heightPx: number) => void
}

export const ChatToolbar: FC<ChatToolbarProps> = memo(function ChatToolbar({
  sessionTitle = '',
  onNewSession,
  onDeleteSession,
  isChatStarted = true,
  conversationId = null,
  isCollaborationEnabled = false,
  currentUserId = null,
  onHeightChange,
}) {
  const { isAuthenticated } = useAuth()
  const headerRef = useHeaderHeight(onHeightChange)
  const t = useTranslations(researchCopy)
  const tChat = useTranslations(chatCopy)
  const tCollab = useTranslations(collaborationCopy)
  const currentSessionId = useChatStore((s) => s.currentConversation?.id)
  const updateConversationTitle = useChatStore((s) => s.updateConversationTitle)

  const isConversationOnServer = useConversationOnServer(conversationId)
  const isSharingReachable = Boolean(
    isCollaborationEnabled &&
      isAuthenticated &&
      isChatStarted &&
      conversationId &&
      isConversationOnServer,
  )
  const sharing = useSharing('conversation', conversationId ?? null, isSharingReachable)
  const [isShareOpen, setIsShareOpen] = useState(false)
  const shareOpenRef = useRef<HTMLButtonElement>(null)
  const [shareInMenu, setShareInMenu] = useState(false)
  const besidePlan = useFilePeekBesideChat()
  const sharingState = isSharingReachable ? sharing.state : null
  const canShare = Boolean(sharingState || (isSharingReachable && sharing.loadError))
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const { locale } = useLocale()
  const sharedChat = useChatStore((s) => s.currentConversation?.shared === true)
  const updatedAt = useChatStore((s) => s.currentConversation?.updatedAt)
  const changedOn = updatedAt ? formatCalendarDate(new Date(updatedAt).toISOString(), locale) : null
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editedTitle, setEditedTitle] = useState(sessionTitle)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const editResolvedRef = useRef(false)

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    }
  }, [isEditingTitle])

  const canRename = isAuthenticated && !!currentSessionId && !!updateConversationTitle

  const showFaces = (sharingState?.entries.length ?? 0) > 1
  const showAudience = Boolean(sharingState && sharingState.visibility !== 'private' && !showFaces)

  const hasPeople = Boolean(
    showAudience || (showFaces && (sharingState?.entries.length ?? 0) > 1),
  )
  const hasStatus = hasPeople
  const canDelete = isAuthenticated && !!currentSessionId && !!onDeleteSession
  const onlyReader = !hasPeople && (sharingState ? sharingState.visibility === 'private' : !isCollaborationEnabled && !sharedChat)

  const startEditingTitle = useCallback(() => {
    if (!canRename) return
    setEditedTitle(sessionTitle)
    editResolvedRef.current = false
    setIsEditingTitle(true)
  }, [canRename, sessionTitle])

  const menuHoldsFocusRef = useRef(false)

  const startEditingTitleFromMenu = useCallback(() => {
    menuHoldsFocusRef.current = canRename
    startEditingTitle()
  }, [canRename, startEditingTitle])

  const handleMenuClosed = useCallback((event: Event) => {
    if (!menuHoldsFocusRef.current) return
    event.preventDefault()
    menuHoldsFocusRef.current = false
    titleInputRef.current?.focus()
    titleInputRef.current?.select()
  }, [])

  const commitTitle = useCallback(() => {
    if (editResolvedRef.current) return
    editResolvedRef.current = true
    setIsEditingTitle(false)
    const trimmed = editedTitle.trim()
    if (trimmed && trimmed !== sessionTitle && currentSessionId && updateConversationTitle) {
      updateConversationTitle(currentSessionId, trimmed)
    }
  }, [editedTitle, sessionTitle, currentSessionId, updateConversationTitle])

  const handleTitleBlur = useCallback(() => {
    if (!menuHoldsFocusRef.current) commitTitle()
  }, [commitTitle])

  const cancelTitleEdit = useCallback(() => {
    editResolvedRef.current = true
    setIsEditingTitle(false)
    setEditedTitle(sessionTitle)
  }, [sessionTitle])

  const handleTitleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        commitTitle()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        cancelTitleEdit()
      }
    },
    [commitTitle, cancelTitleEdit]
  )

  const handleNewSessionClick = useCallback(() => {
    if (!isAuthenticated) return
    onNewSession?.()
  }, [isAuthenticated, onNewSession])

  return (
    <header ref={headerRef} className={cn(THREAD_GUTTER, 'bg-background absolute inset-x-0 top-0 z-20 min-h-12 pb-2 pt-[max(0.5rem,var(--chat-inset-top,env(safe-area-inset-top)))] max-md:px-16 max-md:landscape:flex max-md:landscape:items-start max-md:landscape:gap-2')}>
      <ChatConnectionLine className={cn(THREAD_COLUMN_INNER, 'max-md:landscape:mx-0 max-md:landscape:w-auto max-md:landscape:shrink-0')} />
      <div className={cn(THREAD_COLUMN_INNER, 'flex items-start justify-between gap-3 max-sm:items-stretch sm:items-center max-md:landscape:mx-0 max-md:landscape:min-w-0 max-md:landscape:flex-1')}>
      {!isChatStarted && <PhonePlaceOfShell className="mt-0.5 self-center md:hidden" />}
      <div
        className={cn(
          'pointer-events-auto relative isolate flex min-h-12 min-w-0 items-center gap-0.5 rounded-surface border border-transparent p-0.5 max-sm:flex-1 sm:min-h-[2.625rem] sm:max-w-[calc(100%-12rem)] sm:@max-sm/chat:max-w-[calc(100%-6rem)] sm:@max-sm/chat:min-w-[8.5rem]',
          !isChatStarted && 'max-md:hidden sm:invisible'
        )}
        inert={!isChatStarted || undefined}
        data-slot="chat-header-thread"
      >
        <AnimatePresence initial={false}>
          {isChatStarted && (
            <motion.div
              key="glass"
              aria-hidden="true"
              {...joins}
              className="pointer-events-none absolute -inset-px -z-10 max-md:hidden rounded-surface border border-base bg-card/60 backdrop-blur supports-[backdrop-filter]:bg-card/50"
            />
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {isChatStarted && (
            <motion.div
              key="thread"
              {...joins}
              className="flex min-w-0 flex-1 items-center gap-0.5 self-stretch sm:flex-initial"
              data-slot="chat-header-thread-row"
            >
                            <nav
                className="flex min-h-9 min-w-0 flex-1 flex-col justify-center pl-1 pr-1.5 text-sm max-md:pl-0 pointer-coarse:min-h-11 sm:w-[26rem] sm:flex-initial sm:flex-row sm:items-center sm:justify-start sm:gap-1.5"
                aria-label={tChat('breadcrumb.ariaLabel')}
                data-slot="chat-title-slot"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:contents">
                  {isEditingTitle ? (
                    <input
                      ref={titleInputRef}
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      onKeyDown={handleTitleKeyDown}
                      onBlur={handleTitleBlur}
                      aria-label={tChat('breadcrumb.renameInputAria')}
                      enterKeyHint="done"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className={cn('h-11 w-56 max-w-full rounded-control border bg-card px-2 text-sm font-medium text-foreground pointer-coarse:text-base sm:h-7 sm:pointer-fine:text-xs', FIELD_FOCUS_RING)}
                    />
                  ) : sessionTitle ? (
                    <button data-attr="chat-start-editing-title"
                      type="button"
                      onClick={startEditingTitle}
                      disabled={!canRename}
                      aria-label={canRename ? tChat('breadcrumb.renameTitled', { title: sessionTitle }) : undefined}
                      title={canRename ? tChat('breadcrumb.renameAria') : sessionTitle}
                      className="flex min-h-9 min-w-0 max-w-[420px] flex-1 items-center rounded-control px-1 py-0.5 text-left text-sm font-medium leading-snug text-foreground max-sm:text-section sm:text-xs sm:leading-4 transition-colors duration-quick ease-out motion-reduce:transition-none enabled:cursor-text enabled:hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11 sm:flex-initial"
                    >
                      <ChatTitleText title={sessionTitle} conversationId={currentSessionId} />
                    </button>
                  ) : null}
                  {hasStatus && (
                    <ThreadStatus
                      surface="phone"
                      sharingState={sharingState}
                      currentUserId={currentUserId}
                      onOpenPeople={canShare ? () => setIsShareOpen(true) : undefined}
                      className="flex shrink-0 items-center gap-1.5 pr-0.5 sm:hidden"
                    />
                  )}
                </div>
              </nav>

              {(canRename || canShare || canDelete || isAuthenticated) && (
                <DropdownMenu
                  onOpenChange={(open) => {
                    if (open) setShareInMenu(foldedAway(shareOpenRef.current))
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        'size-11 shrink-0 rounded-[5px] px-0 sm:size-7',
                        !(canRename || canDelete) && 'sm:hidden',
                        !(canRename || canDelete) && canShare && 'sm:@max-sm/chat:inline-flex',
                        !(canRename || canDelete) && canShare && besidePlan && 'sm:pointer-coarse:inline-flex'
                      )}
                      aria-label={t('chatToolbar.moreActions')}
                      title={t('chatToolbar.moreActions')}
                      data-testid="thread-menu"
                    >
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56" onCloseAutoFocus={handleMenuClosed}>
                    <DropdownMenuItem
                      onSelect={handleNewSessionClick}
                      disabled={!isAuthenticated}
                      className="sm:hidden"
                      data-testid="new-chat-menu-item"
                    >
                      <SquarePen className="size-4" aria-hidden="true" />
                      {t('chatToolbar.newChat')}
                    </DropdownMenuItem>
                    {canRename && (
                      <DropdownMenuItem onSelect={startEditingTitleFromMenu} data-testid="rename-session">
                        <PencilLine className="size-4" aria-hidden="true" />
                        {t('chatToolbar.rename')}
                      </DropdownMenuItem>
                    )}
                    {canShare && (
                      <DropdownMenuItem onSelect={() => setIsShareOpen(true)} className={shareInMenu ? undefined : 'sm:hidden'} data-testid="share-button" data-attr="share-open">
                        <Share2 className="size-4" aria-hidden="true" />
                        {tCollab('sharing.action')}
                      </DropdownMenuItem>
                    )}
                    {canDelete && (
                      <DropdownMenuItem variant="destructive" onSelect={() => setIsDeleteOpen(true)} data-testid="delete-session">
                        <Trash2 className="size-4" aria-hidden="true" />
                        {t('chatToolbar.delete')}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <AnimatePresence initial={false}>
                {changedOn && (
                  <motion.span
                    key="changed"
                    {...joins}
                    className="text-muted-foreground text-meta hidden shrink-0 whitespace-nowrap pl-1 pr-2 md:inline @max-xl/chat:hidden"
                    data-testid="chat-changed-on"
                  >
                    {t('chatToolbar.changedOn', { date: changedOn })}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence initial={false}>
        {isChatStarted && (hasStatus || onlyReader || canShare) && (
          <motion.div
            key="people"
            {...joins}
            className={cn(
              'pointer-events-auto flex min-h-12 shrink-0 items-center gap-0.5 rounded-surface border border-base bg-card/60 p-0.5 backdrop-blur supports-[backdrop-filter]:bg-card/50 max-sm:hidden sm:min-h-8',
              !(hasStatus || onlyReader) && '@max-sm/chat:hidden',
              !(hasStatus || onlyReader) && besidePlan && 'pointer-coarse:hidden'
            )}
            data-slot="chat-header-people"
          >
            <AnimatePresence initial={false}>
              {(hasStatus || onlyReader) && (
                <motion.div key="status" {...joins} className="flex items-center gap-1 pl-1 pr-1.5">
                  {onlyReader && <Audience visibility="private" compact />}
                  <ThreadStatus
                    surface="desktop"
                    sharingState={sharingState}
                    currentUserId={currentUserId}
                    onOpenPeople={canShare ? () => setIsShareOpen(true) : undefined}
                    className="contents"
                  />
                </motion.div>
              )}
            </AnimatePresence>
            {canShare && (
              <>
                {(hasStatus || onlyReader) && <div aria-hidden="true" className={cn('mr-1 h-4 w-px bg-border @max-sm/chat:hidden', besidePlan && 'pointer-coarse:hidden')} data-testid="share-open-divider" />}
                <Button
                  ref={shareOpenRef}
                  variant="ghost"
                  size="sm"
                  className={cn('h-7 gap-1.5 rounded-[5px] px-2 text-xs font-medium @max-sm/chat:hidden', besidePlan && 'pointer-coarse:hidden')}
                  onClick={() => setIsShareOpen(true)}
                  data-testid="share-open"
                >
                  <Share2 className="size-4" aria-hidden="true" />
                  {tCollab('sharing.action')}
                </Button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {isSharingReachable && isShareOpen && conversationId && (
        <ShareDialog
          open={isShareOpen}
          onOpenChange={setIsShareOpen}
          resourceId={conversationId}
          sharing={sharing}
          currentUserId={currentUserId}
        />
      )}
      <DeleteSessionConfirmationModal
        open={isDeleteOpen}
        onOpenChange={setIsDeleteOpen}
        sessionTitle={sessionTitle}
        onConfirm={async () => {
          if (currentSessionId) await onDeleteSession?.(currentSessionId)
        }}
      />
    </header>
  )
})

const AUDIENCE_ICON: Record<ResourceVisibility, LucideIcon> = { private: Lock, project: Users, organization: Building2 }

/** Who reads the chat: one press in one shape for every audience, which says it in a sentence. */
function Audience({ visibility, compact = false }: { visibility: ResourceVisibility; compact?: boolean }) {
  const tChat = useTranslations(chatCopy)
  const tCollab = useTranslations(collaborationCopy)
  const Icon = AUDIENCE_ICON[visibility]
  const label = visibility === 'private' ? tChat('privacy.onlyYouShort') : tCollab(`sharing.chip.${visibility}`)
  const statement = visibility === 'private' ? tChat('privacy.onlyYou') : tCollab(`sharing.visibility.${visibility}Hint`)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn('h-7 gap-1.5 rounded-[5px] px-2 text-xs font-medium', compact && '@max-sm/chat:w-7 @max-sm/chat:px-0')}
          title={compact ? label : undefined}
          data-testid="chat-audience"
          data-visibility={visibility}
        >
          <Icon className="size-3.5" aria-hidden="true" />
          <span className={cn(compact && '@max-sm/chat:sr-only')} data-testid="chat-audience-name">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 text-sm" data-testid="chat-audience-statement">
        {statement}
      </PopoverContent>
    </Popover>
  )
}

interface ThreadStatusProps {
  surface: 'phone' | 'desktop'
  sharingState: ResourceSharingState | null
  currentUserId: string | null
  onOpenPeople?: () => void
  className?: string
}

const ThreadStatus: FC<ThreadStatusProps> = ({
  surface,
  sharingState,
  currentUserId,
  onOpenPeople,
  className,
}) => {
  const showFaces = (sharingState?.entries.length ?? 0) > 1
  const showAudience = Boolean(sharingState && sharingState.visibility !== 'private' && !showFaces)
  return (
    <div className={className} data-status-surface={surface}>
      {showFaces && sharingState && (
        <ParticipantStrip
          entries={sharingState.entries}
          currentUserId={currentUserId}
          maxVisible={surface === 'phone' ? 1 : 3}
          onOpen={onOpenPeople}
        />
      )}
      {showAudience && sharingState && <Audience visibility={sharingState.visibility} compact={surface === 'desktop'} />}
    </div>
  )
}
