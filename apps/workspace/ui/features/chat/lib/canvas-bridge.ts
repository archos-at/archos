import type { WireFocusElement, WireFocusPassage, WireFocusRegion } from '@/adapters/api/wire-v2'
import type { AskedElement, AskedPassage } from '../ask-frame'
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
  element?: AskedElement | null
  passage?: AskedPassage | null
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

const GLOBAL_ID = /^[0-9A-Za-z_$]{22}$/
const IFC_CLASS = /^Ifc[A-Za-z]{1,61}$/
const NAMED = 200

const named = (value: string | null): string | null => value?.trim().slice(0, NAMED) || null

export function focusElementOf(element: AskedElement): WireFocusElement | null {
  if (!GLOBAL_ID.test(element.globalId)) return null
  return {
    global_id: element.globalId,
    name: named(element.name),
    ifc_class: element.ifcClass && IFC_CLASS.test(element.ifcClass) ? element.ifcClass : null,
    storey: named(element.storey),
  }
}

const PASSAGE_CHARS = 2000

export function focusPassageOf(passage: AskedPassage): WireFocusPassage | null {
  const text = Array.from(passage.text.trim()).slice(0, PASSAGE_CHARS).join('').trimEnd()
  return text ? { text } : null
}
