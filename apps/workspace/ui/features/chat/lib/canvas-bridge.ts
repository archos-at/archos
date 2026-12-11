import type { WireFocusRegion } from '@/adapters/api/wire-v2'
import { cornersOfBox } from '@/lib/annotations/measure-shapes'
import type { ChatEffort } from '@/lib/reasoning-settings/catalog'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'

export interface CanvasFocusRegion {
  page: number
  x: number
  y: number
  w: number
  h: number
  annotation_id?: string
}

export interface CanvasFocus {
  documentId: string
  fileName: string | null
  versionId: string | null
  versionState: DocumentVersionState | null
  shelf: 'session' | 'project' | 'office_shelf' | null
  region: CanvasFocusRegion | null
  replyInThread: boolean
}

export interface CanvasChatQuestion {
  text: string
  focus: CanvasFocus
  effort?: ChatEffort
}

export type CanvasChatSender = (question: CanvasChatQuestion) => { conversationId: string; turnId: string } | null

let sender: CanvasChatSender | null = null

export const registerCanvasChatSender = (next: CanvasChatSender): (() => void) => {
  sender = next
  return () => {
    if (sender === next) sender = null
  }
}

export const canvasChatSender = (): CanvasChatSender | null => sender

export type CanvasFocusProvider = () => CanvasFocus | null

let focusProvider: CanvasFocusProvider | null = null

export const registerCanvasFocusProvider = (next: CanvasFocusProvider): (() => void) => {
  focusProvider = next
  return () => {
    if (focusProvider === next) focusProvider = null
  }
}

export const openCanvasFocus = (): CanvasFocus | null => focusProvider?.() ?? null

export interface CanvasBeside {
  documentId: string
  fileName: string
  stepBack: () => boolean
}

let beside: CanvasBeside | null = null

export const registerCanvasBeside = (next: CanvasBeside): (() => void) => {
  beside = next
  return () => {
    if (beside === next) beside = null
  }
}

export const canvasBeside = (): CanvasBeside | null => beside

export const canvasStepBack = (): boolean => beside?.stepBack() ?? false

export interface CanvasChatSteer {
  text: string
  focusRegion?: CanvasFocusRegion | null
  onLeftover?: (text: string) => void
}

export type CanvasChatSteerer = (request: CanvasChatSteer) => boolean

let steerer: CanvasChatSteerer | null = null

export const registerCanvasChatSteerer = (next: CanvasChatSteerer): (() => void) => {
  steerer = next
  return () => {
    if (steerer === next) steerer = null
  }
}

export const canvasChatSteerer = (): CanvasChatSteerer | null => steerer

const MIN_SIDE = 0.0001

const share = (value: number): number => Math.min(Math.max(value, 0), 1)

export function focusRegionOf(region: CanvasFocusRegion): WireFocusRegion {
  const w = Math.max(Math.min(region.w, 1 - share(region.x)), MIN_SIDE)
  const h = Math.max(Math.min(region.h, 1 - share(region.y)), MIN_SIDE)
  const left = Math.min(share(region.x), 1 - w)
  const top = Math.min(share(region.y), 1 - h)
  return {
    page: region.page,
    points: cornersOfBox(left, top, w, h),
    ...(region.annotation_id ? { annotation_id: region.annotation_id } : {}),
  }
}
