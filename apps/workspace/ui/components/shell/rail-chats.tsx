'use client'

import type { FocusEvent, JSX, PointerEvent, ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, MessageCircleDashed, MoreHorizontal, PencilLine, Trash2, Users } from 'lucide-react'

import { useSwapFade } from '@/hooks/use-swap-fade'
import { motion, motionSnap, springGlide, useMotionToken } from '@/components/motion'
import { ChatStateMark, YourTurnDot } from '@/components/ui/chat-state-mark'
import { FIELD_FOCUS_RING } from '@/components/ui/focus-ring'
import { Skeleton } from '@/components/ui/skeleton'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLocale, useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { formatRelativeTime } from '@/lib/format'
import { isYourTurn, type ConversationActivity } from '@/lib/turns/conversation-activity'
import { cn } from '@/lib/utils'
import { RailActivePill } from './rail-active-pill'
import { keepPlaces } from './rail-chat-order'

export const RAIL_CHAT_LIMIT = 5

export interface RailChat {
  id: string
  title: string
  provisional?: boolean
  href: string
  current: boolean
  temporary?: boolean
  projectId?: string | null
  shared?: boolean
  locked?: boolean
  activity?: ConversationActivity | null
  lastAt?: string
}

export interface RailChats {
  items: RailChat[]
  chatOpen?: boolean
  openingPath?: string
  allHref: string
  onAllHref?: boolean
  onOpen?: (id: string) => void
  onOpenAll?: () => void
  onRename?: (id: string, title: string) => void
  onDelete?: (id: string) => void
  onWarmOtherSide?: () => void
  callingOnOtherSide?: number
  loading?: boolean
}

const RailChatsContext = createContext<RailChats | null>(null)

export const RailChatsSource = RailChatsContext.Provider

export function useRailChats(): RailChats | null {
  return useContext(RailChatsContext)
}

const ROW = 'relative flex h-7 min-w-0 items-center gap-2.5 rounded-control px-3 text-[13px] transition-colors duration-quick ease-out hover:duration-0 motion-reduce:transition-none pointer-coarse:h-11'

const QUIET = 'text-muted-foreground hover:text-foreground active:text-foreground/70 text-meta flex items-center gap-1.5 rounded-control px-3 font-medium transition-colors duration-quick ease-out motion-reduce:transition-none'

export const RECENT_CHATS_COLLAPSED_STORAGE_KEY = 'sidebar.recent-chats.collapsed'

function useRecentChatsCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(false)
  useLayoutEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY) === '1')
    } catch {
      // Storage unavailable: the list stays open.
    }
  }, [])
  const toggle = useCallback(() => {
    setCollapsed((was) => {
      try {
        window.localStorage.setItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY, was ? '0' : '1')
      } catch {
        // Storage unavailable: the fold holds for this page only.
      }
      return !was
    })
  }, [])
  return [collapsed, toggle]
}

const UNDER_THE_MENU =
  'group-hover/chat:[mask-image:linear-gradient(to_left,transparent_16px,black_40px)] group-focus-within/chat:[mask-image:linear-gradient(to_left,transparent_16px,black_40px)] group-has-[[data-state=open]]/chat:[mask-image:linear-gradient(to_left,transparent_16px,black_40px)] pointer-coarse:[mask-image:none]!'

const GIVES_WAY_TO_THE_MENU =
  'transition-opacity duration-quick ease-out group-hover/chat:opacity-0 group-focus-within/chat:opacity-0 group-has-[[data-state=open]]/chat:opacity-0 motion-reduce:transition-none pointer-coarse:opacity-100!'

export const CHAT_STATE_LABEL = { working: 'chatWorking', waiting: 'chatWaiting', answered: 'chatAnswered', failed: 'chatFailed' } as const

function useRailChatActions(chat: RailChat, chats: RailChats, onRename: () => void): readonly ActionMenuEntry[] {
  const t = useTranslations(navCopy)
  const disabled = chat.activity === 'working'
  const entries: ActionMenuEntry[] = []
  if (chats.onRename && !chat.locked) {
    entries.push({ type: 'item', id: 'rename', label: t('chatRename'), icon: PencilLine, disabled, movesFocus: true, onSelect: onRename, testId: 'rail-chat-rename' })
  }
  if (chats.onDelete) {
    entries.push({ type: 'item', id: 'delete', label: t('chatDelete'), icon: Trash2, variant: 'destructive', disabled, onSelect: () => chats.onDelete?.(chat.id), testId: 'rail-chat-delete' })
  }
  return entries
}

function RailChatMenu({ chat, entries }: { chat: RailChat; entries: readonly ActionMenuEntry[] }): JSX.Element {
  const t = useTranslations(navCopy)
  return (
    <ActionMenu
      mode="dropdown"
      align="start"
      contentClassName="w-48"
      subject={chat.title}
      entries={entries}
      trigger={
        <button
          type="button"
          aria-label={t('chatActions', { title: chat.title })}
          data-testid="rail-chat-menu"
          className="text-muted-foreground hover:text-foreground hover:bg-hover absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-control opacity-0 transition-opacity duration-quick ease-out focus-visible:opacity-100 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 data-[state=open]:opacity-100 motion-reduce:transition-none pointer-coarse:-right-0.5 pointer-coarse:size-11 pointer-coarse:opacity-100"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      }
    />
  )
}

function RailChatRename({ chat, onDone }: { chat: RailChat; onDone: (title: string | null, by: 'keys' | 'leaving') => void }): JSX.Element {
  const t = useTranslations(navCopy)
  const [openedTitle] = useState(chat.title)
  const [title, setTitle] = useState(openedTitle)
  const typed = title === openedTitle ? null : title
  return (
    <input
      autoFocus
      value={title}
      onChange={(event) => setTitle(event.target.value)}
      onFocus={({ target }) => {
        target.select()
        // A long name is read from its start, although all of it is selected.
        requestAnimationFrame(() => (target.scrollLeft = 0))
      }}
      onBlur={() => onDone(typed, 'leaving')}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onDone(typed, 'keys')
        if (event.key === 'Escape') onDone(null, 'keys')
      }}
      aria-label={t('chatRenameInput')}
      data-testid="rail-chat-rename-input"
      className={cn('bg-card text-foreground h-7 w-full rounded-control border px-3 text-[13px] pointer-coarse:h-11 pointer-coarse:text-base', FIELD_FOCUS_RING)}
    />
  )
}

const PENDING_ROW_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3'] as const

function RailChatTitle({ chat }: { chat: RailChat }): JSX.Element {
  const t = useTranslations(navCopy)
  const [born] = useState({ provisional: chat.provisional === true, title: chat.title })
  const fade = useMotionToken(motionSnap)
  if (chat.provisional && !chat.title) {
    return (
      <span className="flex items-center" data-testid="rail-chat-title-pending">
        <Skeleton className="h-2.5 w-24 max-w-full" />
        <span className="sr-only">{t('newChat')}</span>
      </span>
    )
  }
  return (
    <motion.span
      key={chat.title}
      initial={born.provisional && chat.title !== born.title ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={fade}
      data-provisional={chat.provisional || undefined}
      className={cn(
        'block truncate',
        chat.activity === 'answered' && 'font-medium',
        chat.provisional ? 'text-subtle' : (chat.activity === 'answered' || isYourTurn(chat.activity)) && 'text-foreground'
      )}
    >
      {chat.title}
    </motion.span>
  )
}

function RailChatPeek({ chat, children }: { chat: RailChat; children: ReactNode }): JSX.Element {
  const t = useTranslations(navCopy)
  const { locale } = useLocale()
  const about = [
    chat.activity && t(`chatState.${chat.activity}`),
    chat.lastAt && t('chatLast', { when: formatRelativeTime(chat.lastAt, locale) }),
  ].filter(Boolean)
  return (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="max-w-72" data-testid="rail-chat-peek">
        {chat.temporary ? t('temporaryChatTitle', { title: chat.title }) : chat.title}
        {about.length > 0 && <span className="block font-normal opacity-70">{about.join(' · ')}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

function RailChatEntry({ chat, chats, onRename }: { chat: RailChat; chats: RailChats; onRename: () => void }): JSX.Element {
  const t = useTranslations(navCopy)
  const entries = useRailChatActions(chat, chats, onRename)
  const hasMenu = entries.length > 0
  const marked = Boolean(chat.shared || chat.temporary || chat.activity === 'working' || isYourTurn(chat.activity))
  return (
    <ActionMenu mode="context" contentClassName="w-48" subject={chat.title} entries={entries} asChild>
      <div className="contents">
      <RailChatPeek chat={chat}>
        <Link
          href={chat.href}
          aria-current={chat.current ? 'page' : undefined}
          onClick={(event) => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey) chats.onOpen?.(chat.id)
          }}
          data-focus-inset
          className={cn(
            ROW,
            hasMenu && 'pointer-coarse:pr-12',
            chat.current
              ? 'text-foreground font-medium'
              : 'text-muted-foreground group-hover/chat:bg-selected group-hover/chat:text-foreground group-has-[[data-state=open]]/chat:bg-selected active:bg-pressed'
          )}
        >
          {chat.current && <RailActivePill />}
          <span className={cn('relative min-w-0 flex-1', hasMenu && !marked && UNDER_THE_MENU)}>
            <RailChatTitle chat={chat} />
          </span>
          {chat.activity && <span className="sr-only">{t(CHAT_STATE_LABEL[chat.activity])}</span>}
          {marked && (
            <span className={cn('relative flex shrink-0 items-center gap-1.5', hasMenu && GIVES_WAY_TO_THE_MENU)}>
              {chat.shared && (
                <>
                  <Users className="text-subtle size-3.5" aria-hidden data-testid="rail-chat-shared" />
                  <span className="sr-only">{t('sharedChat')}</span>
                </>
              )}
              {chat.temporary && (
                <>
                  <MessageCircleDashed className="text-subtle size-3.5" aria-hidden data-testid="rail-chat-temporary" />
                  <span className="sr-only">{t('temporaryChat')}</span>
                </>
              )}
              <ChatStateMark state={chat.activity} still={chat.current} />
            </span>
          )}
        </Link>
      </RailChatPeek>
      <RailChatMenu chat={chat} entries={entries} />
      </div>
    </ActionMenu>
  )
}

function useSteadyRows(now: readonly RailChat[]): {
  rows: readonly RailChat[]
  steady: {
    onPointerEnter: (event: PointerEvent) => void
    onPointerLeave: () => void
    onFocus: (event: FocusEvent) => void
    onBlur: (event: FocusEvent) => void
  }
} {
  const [stood, setStood] = useState<readonly string[] | null>(null)
  const rows = stood ? keepPlaces(stood, now) : now
  const hold = (): void => setStood((held) => held ?? now.map((chat) => chat.id))
  const release = (): void => setStood(null)
  return {
    rows,
    steady: {
      onPointerEnter: (event) => event.pointerType === 'mouse' && hold(),
      onPointerLeave: release,
      onFocus: (event) => event.target.matches(':focus-visible') && hold(),
      onBlur: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) release()
      },
    },
  }
}

export function RailChatList({ chats }: { chats: RailChats }): JSX.Element | null {
  const t = useTranslations(navCopy)
  const listId = useId()
  const [collapsed, toggle] = useRecentChatsCollapsed()
  const [renaming, setRenaming] = useState<string | null>(null)
  const glide = useMotionToken(springGlide)
  const fade = useMotionToken(motionSnap)
  const [firstIds] = useState(() => new Set(chats.items.map((chat) => chat.id)))
  const { rows, steady } = useSteadyRows(chats.items)
  const listRef = useRef<HTMLDivElement>(null)
  useSwapFade(listRef, collapsed)
  const renamedByKeys = useRef<string | null>(null)
  useEffect(() => {
    const id = renamedByKeys.current
    if (renaming !== null || id === null) return
    renamedByKeys.current = null
    listRef.current?.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(id)}"] a`)?.focus()
  }, [renaming])
  const finishRename = (chat: RailChat, title: string | null, by: 'keys' | 'leaving'): void => {
    if (by === 'keys') renamedByKeys.current = chat.id
    setRenaming(null)
    const next = title?.trim()
    if (next && next !== chat.title) chats.onRename?.(chat.id, next)
  }
  if (chats.items.length === 0 && !chats.loading) return null
  return (
    <section aria-label={t('recentChats')} data-rail-wide="" className={cn('arrives mt-6 max-md:mt-4 flex min-h-0 flex-col', !collapsed && 'flex-1')}>
      {/* The heading is the fold: the chevron points down while the list is open and right while it is folded. */}
      <h2 className="shrink-0">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-controls={listId}
          data-focus-inset
          data-testid="rail-chats-toggle"
          className={cn(QUIET, 'group/heading mb-0.5 h-6 w-full pointer-coarse:h-11')}
        >
          {t('recentChats')}
          <ChevronDown
            className={cn(
              'size-3.5 shrink-0 transition-[rotate,opacity] duration-quick ease-out motion-reduce:transition-none',
              collapsed ? '-rotate-90' : 'opacity-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100 pointer-coarse:opacity-100'
            )}
            aria-hidden
          />
          {collapsed && <FoldedNews chats={chats.items} />}
        </button>
      </h2>
      <div ref={listRef} id={listId} hidden={collapsed} className={cn('min-h-0 flex-col', !collapsed && 'flex')}>
        {/* `p-px` (and `-mx-px`, so the rows keep their edge), because a scroll box clips on every side: with `py-px`
            alone the current row's 1px edge was cut at its left and right. The foot fades while more lies below. */}
        <motion.ul layoutScroll aria-label={t('recentChats')} aria-busy={chats.loading || undefined} {...steady} className="supports-[animation-timeline:scroll()]:scroll-fade-bottom -mx-px flex min-h-0 flex-col gap-px overflow-y-auto overscroll-contain p-px" data-testid="rail-chats">
          {rows.map((chat) => (
            <motion.li
              key={chat.id}
              data-chat-id={chat.id}
              layout="position"
              initial={firstIds.has(chat.id) ? false : { opacity: 0 }}
              animate={{ opacity: 1, transition: fade }}
              transition={glide}
              className="group/chat relative shrink-0"
            >
              {renaming === chat.id ? (
                <RailChatRename chat={chat} onDone={(title, by) => finishRename(chat, title, by)} />
              ) : (
                <RailChatEntry chat={chat} chats={chats} onRename={() => setRenaming(chat.id)} />
              )}
            </motion.li>
          ))}
          {chats.loading &&
            PENDING_ROW_WIDTHS.slice(chats.items.length).map((width) => (
              <li key={width} aria-hidden className={cn(ROW, 'shrink-0')} data-testid="rail-chat-pending">
                <Skeleton className={cn('h-2.5', width)} />
              </li>
            ))}
        </motion.ul>
        {/* Always right below the last chat and never scrolled away, so the way to an older one has one place. */}
        <motion.div layout={chats.loading ? undefined : 'position'} transition={glide} className="mt-1 shrink-0">
          <Link
            href={chats.allHref}
            onClick={chats.onOpenAll}
            onNavigate={(event) => chats.onAllHref && event.preventDefault()}
            data-focus-inset
            data-testid="rail-all-chats"
            className={cn(QUIET, 'h-7 pointer-coarse:h-11')}
          >
            {t('allChats')}
          </Link>
        </motion.div>
      </div>
    </section>
  )
}

function FoldedNews({ chats }: { chats: readonly RailChat[] }): JSX.Element | null {
  const t = useTranslations(navCopy)
  const count = chats.filter((chat) => isYourTurn(chat.activity)).length
  if (count === 0) return null
  return (
    <span className="ml-auto" data-testid="rail-chats-folded-news">
      <YourTurnDot />
      <span className="sr-only">{t('chatsWaiting', { count })}</span>
    </span>
  )
}
