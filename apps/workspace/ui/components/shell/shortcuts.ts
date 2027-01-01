import type { ComponentType } from 'react'
import {
  Clock,
  ArrowDownUp,
  ArrowLeftRight,
  AtSign,
  Hash,
  Building2,
  CircleCheck,
  Command,
  Copy,
  CornerDownLeft,
  Delete,
  Eye,
  FolderUp,
  Box,
  Maximize2,
  Move,
  Pencil,
  Reply,
  Scissors,
  Trash2,
  Undo2,
  UserRound,
  FolderKanban,
  Keyboard,
  ListOrdered,
  MoreHorizontal,
  MailOpen,
  MessageCircle,
  MessageSquarePlus,
  SquareCheck,
  SquareDashed,
  WrapText,
  X,
} from 'lucide-react'

import { jumpSections, type ProjectSectionFlags, type ProjectSectionKey } from './project-sections'
import { NEW_PERSONAL_CHAT_HREF, PERSONAL_CHAT_PATH, PERSONAL_SHELF_PATH } from './rail-mode'
import type { RailSide } from './rail-side'

export type ShortcutIcon = ComponentType<{ className?: string }>

export type KeyCap = string

export const MOD: KeyCap = 'mod'

export type KeySegment =
  | { kind: 'chord'; caps: readonly KeyCap[] }
  | { kind: 'then' }
  | { kind: 'or' }
  | { kind: 'range' }

const chord = (...caps: KeyCap[]): KeySegment => ({ kind: 'chord', caps })
const THEN: KeySegment = { kind: 'then' }
const OR: KeySegment = { kind: 'or' }
const RANGE: KeySegment = { kind: 'range' }

export function modifierLabel(platform: string | undefined | null): '⌘' | 'Ctrl' {
  return /mac|iphone|ipad|ipod/i.test(platform ?? '') ? '⌘' : 'Ctrl'
}

export const LEADER_KEY = 'g'

export const LEADER_TIMEOUT_MS = 1500

/** Whoever knows the second key has pressed it by now; whoever waits is shown it. */
export const JUMP_HINTS_AFTER_MS = 180

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Fn',
  'FnLock',
  'Hyper',
  'Meta',
  'NumLock',
  'OS',
  'ScrollLock',
  'Shift',
  'Super',
  'Symbol',
  'SymbolLock',
])

export function isModifierKey(key: string): boolean {
  return MODIFIER_KEYS.has(key)
}

export interface ShortcutFlags extends ProjectSectionFlags {
  inboundMail?: boolean
  insideProgram?: boolean
}

export interface JumpTarget {
  key: string
  label: { namespace: 'nav' | 'collaboration' | 'shortcuts'; key: string }
  href: (projectId: string | null) => string | null
  /** Where the same key leads on the personal side, for a section that has its counterpart there. */
  personalHref?: string
  scoped: boolean
  icon: ShortcutIcon
}

export const PERSONAL_JUMP_KEY = 'm'

/** A new chat, another project, the search. */
const INSIDE_PROGRAM_KEYS: readonly string[] = ['c', 'p', 'u']

const PERSONAL_COUNTERPART: Partial<Record<ProjectSectionKey, string>> = {
  chat: NEW_PERSONAL_CHAT_HREF,
  files: PERSONAL_SHELF_PATH,
}

const OFFICE_JUMP_TARGETS: readonly JumpTarget[] = [
  {
    key: PERSONAL_JUMP_KEY,
    label: { namespace: 'nav', key: 'railModePersonal' },
    href: () => PERSONAL_CHAT_PATH,
    scoped: false,
    icon: UserRound,
  },
  {
    key: 'p',
    label: { namespace: 'nav', key: 'projectSwitcher.allProjects' },
    href: () => '/app/projects',
    scoped: false,
    icon: FolderKanban,
  },
  {
    key: 'o',
    label: { namespace: 'nav', key: 'userMenu.organization' },
    href: () => '/app/organization',
    scoped: false,
    icon: Building2,
  },
]

export function jumpTargets(flags: ShortcutFlags): JumpTarget[] {
  const sections: JumpTarget[] = jumpSections(flags).map((section) => ({
    key: section.shortcutKey as string,
    label: section.label ?? { namespace: 'nav' as const, key: `sections.${section.i18nKey}` },
    href: (projectId: string | null) => {
      if (section.href) return section.href
      if (!projectId) return null
      return section.segment ? `/app/projects/${projectId}/${section.segment}` : `/app/projects/${projectId}`
    },
    personalHref: PERSONAL_COUNTERPART[section.key],
    scoped: !section.href,
    icon: section.icon,
  }))

  const targets = [...OFFICE_JUMP_TARGETS, ...sections]
  return flags.insideProgram ? targets.filter((target) => INSIDE_PROGRAM_KEYS.includes(target.key)) : targets
}

export function resolveJump(
  key: string,
  flags: ShortcutFlags,
  side: RailSide | null,
): string | null {
  const target = jumpTargets(flags).find((candidate) => candidate.key === key.toLowerCase())
  if (!target) return null
  return target.href(side?.projectId ?? null) ?? (side?.mode === 'personal' ? (target.personalHref ?? null) : null)
}

export type ShortcutGroupId = 'general' | 'navigation' | 'chat' | 'search' | 'files' | 'model' | 'review' | 'inbox' | 'inboundMail'

export const AGENT_ICON = 'agent'

export interface ShortcutRow {
  id: string
  label: { namespace: 'nav' | 'collaboration' | 'shortcuts'; key: string }
  keys: readonly KeySegment[]
  icon: ShortcutIcon | typeof AGENT_ICON
  gate?: keyof ShortcutFlags
}

export interface ShortcutSection {
  id: ShortcutGroupId
  rows: ShortcutRow[]
  note: boolean
}

const shortcutLabel = (key: string) => ({ namespace: 'shortcuts' as const, key })

export function shortcutSections(flags: ShortcutFlags): ShortcutSection[] {
  const targets = jumpTargets(flags)

  const sections: ShortcutSection[] = [
    {
      id: 'general',
      note: false,
      rows: [
        {
          id: 'palette',
          label: shortcutLabel('palette'),
          keys: [chord(MOD, 'K')],
          icon: Command,
        },
        {
          id: 'cheatsheet',
          label: shortcutLabel('cheatsheet'),
          keys: [chord('?')],
          icon: Keyboard,
        },
        {
          id: 'dismiss',
          label: shortcutLabel('dismiss'),
          keys: [chord('Esc')],
          icon: X,
        },
      ],
    },
    {
      id: 'navigation',
      note: targets.some((target) => target.scoped),
      rows: targets.map((target) => ({
        id: `jump-${target.key}`,
        label: target.label,
        keys: [chord(LEADER_KEY.toUpperCase()), THEN, chord(target.key.toUpperCase())],
        icon: target.icon,
      })),
    },
    {
      id: 'chat',
      note: false,
      rows: [
        {
          id: 'sendMessage',
          label: shortcutLabel('sendMessage'),
          keys: [chord('Enter'), OR, chord(MOD, 'Enter')],
          icon: CornerDownLeft,
        },
        {
          id: 'newLine',
          label: shortcutLabel('newLine'),
          keys: [chord('Shift', 'Enter')],
          icon: WrapText,
        },
        {
          id: 'recallQuestion',
          label: shortcutLabel('recallQuestion'),
          keys: [chord('↑')],
          icon: Pencil,
        },
        {
          id: 'mention',
          label: shortcutLabel('mention'),
          keys: [chord('@')],
          icon: AtSign,
          gate: 'canCollaborate',
        },
        {
          id: 'reference',
          label: shortcutLabel('reference'),
          keys: [chord('#')],
          icon: Hash,
        },
        {
          id: 'chooseOption',
          label: shortcutLabel('chooseOption'),
          keys: [chord('1'), RANGE, chord('9')],
          icon: ListOrdered,
        },
      ],
    },
    {
      id: 'search',
      note: false,
      rows: [
        { id: 'searchHitActions', label: shortcutLabel('searchHitActions'), keys: [chord('Shift', 'F10')], icon: MoreHorizontal },
      ],
    },
    {
      id: 'files',
      note: false,
      rows: [
        { id: 'filesSelectAll', label: shortcutLabel('filesSelectAll'), keys: [chord(MOD, 'A')], icon: SquareCheck },
        { id: 'filesExtend', label: shortcutLabel('filesExtend'), keys: [chord('Shift', '↑'), OR, chord('Shift', '↓')], icon: ArrowDownUp },
        { id: 'filesClear', label: shortcutLabel('filesClear'), keys: [chord('Esc')], icon: X },
        { id: 'filesRename', label: shortcutLabel('filesRename'), keys: [chord('F2')], icon: Pencil },
        { id: 'filesDelete', label: shortcutLabel('filesDelete'), keys: [chord('⌦'), OR, chord('⌘', '⌫')], icon: Trash2 },
        { id: 'filesUp', label: shortcutLabel('filesUp'), keys: [chord('Alt', '↑'), OR, chord('⌫')], icon: FolderUp },
        { id: 'filesCut', label: shortcutLabel('filesCut'), keys: [chord(MOD, 'X'), THEN, chord(MOD, 'V')], icon: Scissors },
        { id: 'filesCopy', label: shortcutLabel('filesCopy'), keys: [chord(MOD, 'C'), THEN, chord(MOD, 'V')], icon: Copy },
        { id: 'filesCopyDrop', label: shortcutLabel('filesCopyDrop'), keys: [chord('Alt')], icon: Copy },
        { id: 'filesUndo', label: shortcutLabel('filesUndo'), keys: [chord(MOD, 'Z')], icon: Undo2 },
      ],
    },
    {
      id: 'model',
      note: false,
      rows: [
        { id: 'modelAddPick', label: shortcutLabel('modelAddPick'), keys: [chord('Shift'), OR, chord(MOD)], icon: SquareCheck },
        { id: 'modelMarquee', label: shortcutLabel('modelMarquee'), keys: [chord(MOD)], icon: SquareDashed },
        { id: 'modelPan', label: shortcutLabel('modelPan'), keys: [chord('Shift')], icon: Move },
        { id: 'modelFit', label: shortcutLabel('modelFit'), keys: [chord('F')], icon: Maximize2 },
        { id: 'modelBack', label: shortcutLabel('modelBack'), keys: [chord('Esc')], icon: Box },
      ],
    },
    {
      id: 'review',
      note: false,
      rows: [
        { id: 'filesStep', label: shortcutLabel('filesStep'), keys: [chord('←'), OR, chord('→')], icon: ArrowLeftRight },
        { id: 'reviewPoint', label: shortcutLabel('reviewPoint'), keys: [chord('C')], icon: MessageSquarePlus },
        { id: 'reviewRegion', label: shortcutLabel('reviewRegion'), keys: [chord('R')], icon: SquareDashed },
        { id: 'reviewAsk', label: shortcutLabel('reviewAsk'), keys: [chord('P')], icon: AGENT_ICON },
        { id: 'reviewStep', label: shortcutLabel('reviewStep'), keys: [chord('J'), OR, chord('K')], icon: ArrowDownUp },
        { id: 'reviewSettle', label: shortcutLabel('reviewSettle'), keys: [chord('E')], icon: CircleCheck },
        { id: 'reviewDismiss', label: shortcutLabel('reviewDismiss'), keys: [chord('⌫')], icon: Delete },
        { id: 'reviewChat', label: shortcutLabel('reviewChat'), keys: [chord('/')], icon: MessageCircle },
      ],
    },
    {
      id: 'inbox',
      note: false,
      rows: [
        { id: 'inboxStep', label: shortcutLabel('inboxStep'), keys: [chord('J'), OR, chord('K')], icon: ArrowDownUp, gate: 'canAccessInbox' },
        { id: 'inboxOpen', label: shortcutLabel('inboxOpen'), keys: [chord('Enter')], icon: CornerDownLeft, gate: 'canAccessInbox' },
        { id: 'inboxArchive', label: shortcutLabel('inboxArchive'), keys: [chord('E')], icon: CircleCheck, gate: 'canAccessInbox' },
        { id: 'inboxReply', label: shortcutLabel('inboxReply'), keys: [chord('R')], icon: Reply, gate: 'canAccessInbox' },
        { id: 'inboxLater', label: shortcutLabel('inboxLater'), keys: [chord('H')], icon: Clock, gate: 'canAccessInbox' },
        { id: 'inboxBringBack', label: shortcutLabel('inboxBringBack'), keys: [chord('Z')], icon: Undo2, gate: 'canAccessInbox' },
        { id: 'inboxToggleRead', label: shortcutLabel('inboxToggleRead'), keys: [chord('U')], icon: MailOpen, gate: 'canAccessInbox' },
      ],
    },
    {
      id: 'inboundMail',
      note: false,
      rows: [
        { id: 'inboundMailStep', label: shortcutLabel('inboundMailStep'), keys: [chord('J'), OR, chord('K')], icon: ArrowDownUp, gate: 'inboundMail' },
        { id: 'inboundMailOpen', label: shortcutLabel('inboundMailOpen'), keys: [chord('Enter')], icon: CornerDownLeft, gate: 'inboundMail' },
        { id: 'inboundMailSelect', label: shortcutLabel('inboundMailSelect'), keys: [chord('X')], icon: SquareCheck, gate: 'inboundMail' },
        { id: 'inboundMailPreview', label: shortcutLabel('inboundMailPreview'), keys: [chord('Space')], icon: Eye, gate: 'inboundMail' },
        { id: 'inboundMailFile', label: shortcutLabel('inboundMailFile'), keys: [chord('E')], icon: CircleCheck, gate: 'inboundMail' },
        { id: 'inboundMailDismiss', label: shortcutLabel('inboundMailDismiss'), keys: [chord('⌫')], icon: Delete, gate: 'inboundMail' },
      ],
    },
  ]

  return sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter((row) => !row.gate || Boolean(flags[row.gate])),
    }))
    .filter((section) => section.rows.length > 0)
}
