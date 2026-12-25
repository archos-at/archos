import type { ReactNode } from 'react'
import { create } from 'zustand'
import { useChatStore } from '@/features/chat/store'
import { sideOfThisPage } from '@/components/shell/org-sections'
import { PHONE_ON_ITS_SIDE_QUERY } from '@/hooks/phone-on-its-side'
import type { CopyItems } from '../hooks/use-copy-run'
import type { CanvasQuestion } from '../lib/canvas-turn-client'
import type { DocumentScope } from '../components/document-actions'
import type { FileItem } from '../components/project-file-workspace'
import type { RevisionLinks } from '@/lib/documents/revision-links'
import type { MarkTally } from '@/lib/annotations/types'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import type { PageRegion } from '@/shared/page-region'
import type { SourceTint } from '@/lib/source-kinds'
import type {
  DocumentLifecyclePermission,
  DocumentVersionState,
} from '@/lib/documents/lifecycle-types'
import { inferDocumentKind, isDrawingKind } from '../document-kind'

export type FilePreviewMode = 'modal' | 'peek' | 'expanded'

export const FILE_PEEK_WIDTH_MIN = 280
export const FILE_PEEK_WIDTH_MAX = 960
export const FILE_PEEK_WIDTH_DEFAULT = 320
export const FILE_PEEK_WIDTH_DRAWING = 480
export const FILE_PEEK_CHAT_MIN = 360

const FILE_PEEK_LANDSCAPE_SHARE = 0.45
const FILE_PEEK_DRAWING_SHARE = 0.42
/** A page of text beside the chat, wide enough that its words can be read. */
const FILE_PEEK_PAGE_SHARE = 0.36

export function defaultPeekWidth(): number {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return FILE_PEEK_WIDTH_DEFAULT
  }
  if (!window.matchMedia(PHONE_ON_ITS_SIDE_QUERY).matches) return FILE_PEEK_WIDTH_DEFAULT
  return clampPeekWidth(window.innerWidth * FILE_PEEK_LANDSCAPE_SHARE)
}

export const FILE_PEEK_WIDTH_STORAGE_KEY = 'filePeek.width'

export function clampPeekWidth(width: number): number {
  return Math.min(FILE_PEEK_WIDTH_MAX, Math.max(FILE_PEEK_WIDTH_MIN, Math.round(width)))
}

export function readStoredPeekWidth(): number | null {
  try {
    const stored = window.localStorage.getItem(FILE_PEEK_WIDTH_STORAGE_KEY)
    if (stored === null || stored.trim() === '') return null
    const parsed = Number(stored)
    return Number.isFinite(parsed) ? clampPeekWidth(parsed) : null
  } catch {
    return null
  }
}

function persistPeekWidth(width: number): void {
  try {
    window.localStorage.setItem(FILE_PEEK_WIDTH_STORAGE_KEY, String(width))
  } catch {
    // Storage unavailable — the width still holds for this session.
  }
}

export function peekWidthFor(file: Pick<FileItem, 'filename' | 'contentType' | 'tags'>, width: number): number {
  const drawing = isDrawingKind(inferDocumentKind({ filename: file.filename, contentType: file.contentType, tags: file.tags }))
  const share = readStoredPeekWidth() === null && typeof window !== 'undefined' ? window.innerWidth : 0
  if (drawing) return clampPeekWidth(Math.max(width, FILE_PEEK_WIDTH_DRAWING, share * FILE_PEEK_DRAWING_SHARE))
  return share > 0 ? clampPeekWidth(Math.max(width, share * FILE_PEEK_PAGE_SHARE)) : width
}

export function isFilePeekVisible(state?: {
  file: FileItem | null
  hidden: boolean
  mode: FilePreviewMode
}): boolean {
  const current = state ?? useFilePreviewStore.getState()
  return current.file != null && !current.hidden && (current.mode === 'peek' || current.mode === 'expanded')
}

function clearMatchingComposerSubject(file: FileItem | null): void {
  if (!file) return
  const chat = useChatStore.getState()
  if (chat.composerSubject?.resourceId === file.id) {
    chat.setComposerSubject(null)
  }
}

export interface FilePreviewContext {
  projectId?: string
  projectName?: string
  canManage?: boolean
  scope?: DocumentScope
  shelf?: CanvasQuestion['shelf']
  canCollaborate?: boolean
  showModels?: boolean
  lifecyclePermissions?: readonly DocumentLifecyclePermission[]
  viewerUserId?: string | null
  detailsLead?: ReactNode
  onRenamed?: (fileId: string, displayName: string | null) => void
  onDeleted?: (fileId: string) => void
  onMoved?: (fileId: string, folderId: string | null) => void
  onArranged?: (fileId: string, facts: PageShelfFacts) => void
  onCopy?: CopyItems
  onReingested?: (fileId: string, status: string) => void
  onTagsUpdated?: (fileId: string, tags: string[], topics?: string[]) => void
  onOpenDocument?: (fileId: string) => void
  onRevisionChanged?: (fileId: string, revision: RevisionLinks | null) => void
  onLifecycleChanged?: (
    fileId: string,
    summary: { versionState: DocumentVersionState; versionCount: number },
  ) => void
  onMarksChanged?: (fileId: string, marks: MarkTally | null) => void
}

export interface ViewerTarget {
  fileId: string
  page: number | null
  passage: string | null
  regions: readonly PageRegion[] | null
  /** The source a cited passage stands for, whose colour marks it on the page. */
  tint?: SourceTint
  key: string
}

export interface PreviewWalk {
  files: readonly FileItem[]
  complete: boolean
  open: (fileId: string) => void
}

interface FilePreviewState {
  walk: PreviewWalk | null
  steppedTo: string | null
  viewerTarget: ViewerTarget | null
  setViewerTarget: (target: ViewerTarget | null) => void
  file: FileItem | null
  side: string | null | undefined
  mode: FilePreviewMode
  hidden: boolean
  handoff: boolean
  keepsSubject: boolean
  peekWidth: number
  ownPeekWidth: number
  context: FilePreviewContext
  open: (file: FileItem, mode: FilePreviewMode, context?: FilePreviewContext) => void
  /** Shows a file as a page in the place that lists it, with that place's whole context; closing it there keeps what the chat asks about. */
  reveal: (file: FileItem, context: FilePreviewContext) => void
  showOn: (side: string | null | undefined) => void
  peek: () => void
  expand: () => void
  hide: () => void
  close: () => void
  drop: (fileId: string) => void
  beginHandoff: () => void
  endHandoff: () => void
  setPeekWidth: (width: number) => void
  restorePeekWidth: () => number | null
  /** Changes the held file only while it still is the one the change is about: answers come late. */
  patchFile: (fileId: string, patch: Partial<FileItem>) => void
}

export const useFilePreviewStore = create<FilePreviewState>((set, get) => ({
  walk: null,
  steppedTo: null,
  viewerTarget: null,
  setViewerTarget: (viewerTarget) => set({ viewerTarget }),
  file: null,
  side: undefined,
  mode: 'modal',
  hidden: false,
  handoff: false,
  keepsSubject: false,
  peekWidth: FILE_PEEK_WIDTH_DEFAULT,
  ownPeekWidth: FILE_PEEK_WIDTH_DEFAULT,
  context: {},

  open: (file, mode, context) =>
    set({
      file,
      side: sideOfThisPage(),
      mode,
      hidden: false,
      keepsSubject: false,
      viewerTarget: null,
      peekWidth: mode === 'peek' ? peekWidthFor(file, get().peekWidth) : get().peekWidth,
      context: context ?? {},
    }),

  reveal: (file, context) => {
    const { file: held, viewerTarget } = get()
    const same = held?.id === file.id
    set({
      file: same ? held : file,
      side: sideOfThisPage(),
      mode: 'modal',
      hidden: false,
      keepsSubject: true,
      steppedTo: null,
      viewerTarget: same ? viewerTarget : null,
      context,
    })
  },

  showOn: (side) => {
    const { file, side: openedOn } = get()
    if (file && openedOn !== undefined && openedOn !== side) get().close()
  },

  beginHandoff: () => {
    if (get().file) set({ handoff: true })
  },

  endHandoff: () => set({ handoff: false }),

  peek: () => {
    const { file, mode, hidden, peekWidth } = get()
    if (!file) return
    const arriving = mode !== 'peek' || hidden
    set({ mode: 'peek', hidden: false, keepsSubject: false, peekWidth: arriving ? peekWidthFor(file, peekWidth) : peekWidth })
  },

  expand: () => {
    if (!get().file) return
    set({ mode: 'expanded', hidden: false, keepsSubject: false })
  },

  hide: () => {
    set({ hidden: true, mode: get().mode === 'modal' ? 'modal' : 'peek' })
  },

  close: () => {
    const { file, keepsSubject } = get()
    set({ file: null, hidden: false, mode: 'modal', handoff: false, keepsSubject: false, viewerTarget: null })
    if (!keepsSubject) clearMatchingComposerSubject(file)
  },

  drop: (fileId) => {
    const held = get().file
    if (held?.id === fileId) {
      set({ file: null, hidden: false, mode: 'modal', handoff: false, keepsSubject: false, viewerTarget: null })
    }
    const chat = useChatStore.getState()
    if (chat.composerSubject?.resourceId === fileId) chat.setComposerSubject(null)
  },

  setPeekWidth: (width) => {
    const next = clampPeekWidth(width)
    set({ peekWidth: next, ownPeekWidth: next })
    persistPeekWidth(next)
  },

  restorePeekWidth: () => {
    const stored = readStoredPeekWidth()
    if (stored === null) {
      const fallback = defaultPeekWidth()
      if (fallback === FILE_PEEK_WIDTH_DEFAULT) return null
      set({ peekWidth: fallback, ownPeekWidth: fallback })
      return fallback
    }
    set({ peekWidth: stored, ownPeekWidth: stored })
    return stored
  },

  patchFile: (fileId, patch) => {
    const current = get().file
    if (current?.id !== fileId) return
    set({ file: { ...current, ...patch } })
  },
}))
