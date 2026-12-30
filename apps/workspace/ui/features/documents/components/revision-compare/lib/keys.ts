import type { CompareMode } from '../types'

export type CompareKeyAction =
  | { type: 'page'; delta: 1 | -1 }
  | { type: 'edge'; edge: 'first' | 'last' }
  | { type: 'mode'; mode: CompareMode }
  | { type: 'changes' }
  | { type: 'change'; delta: 1 | -1 }
  | { type: 'zoom'; direction: 1 | -1 }
  | { type: 'fit' }

const MODE_KEYS: Record<string, CompareMode> = { '1': 'side', '2': 'overlay', '3': 'swipe' }

interface KeyLike {
  key: string
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}

export function compareKeyAction(event: KeyLike): CompareKeyAction | null {
  if (event.altKey) return null
  if (event.key === '0') return { type: 'fit' }
  if (event.ctrlKey || event.metaKey) return null
  if (event.key === 'ArrowRight' || event.key === 'PageDown') return { type: 'page', delta: 1 }
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') return { type: 'page', delta: -1 }
  if (event.key === 'Home') return { type: 'edge', edge: 'first' }
  if (event.key === 'End') return { type: 'edge', edge: 'last' }
  if (event.key === 'l' || event.key === 'L') return { type: 'changes' }
  if (event.key === 'j' || event.key === 'J') return { type: 'change', delta: 1 }
  if (event.key === 'k' || event.key === 'K') return { type: 'change', delta: -1 }
  if (event.key === '+' || event.key === '=') return { type: 'zoom', direction: 1 }
  if (event.key === '-' || event.key === '_') return { type: 'zoom', direction: -1 }
  const mode = MODE_KEYS[event.key]
  return mode ? { type: 'mode', mode } : null
}

const TEXT_TAGS = new Set(['TEXTAREA', 'SELECT'])
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

export function keyBelongsToTarget(key: string, target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || TEXT_TAGS.has(target.tagName)) return true
  const isRange = target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'range'
  if (target.tagName === 'INPUT' && !isRange) return true
  return SLIDER_KEYS.has(key) && (isRange || target.getAttribute('role') === 'slider')
}
