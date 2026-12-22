export const RAIL_COOKIE = 'rail'

export const SIDEBAR_WIDTH = 272
export const SIDEBAR_WIDTH_MIN = 200
export const SIDEBAR_WIDTH_MAX = 420

const A_YEAR = 60 * 60 * 24 * 365

export interface RailMemory {
  open: boolean
  width: number
}

export function clampWidth(value: number): number {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(value)))
}

export function railFromCookie(value: string | undefined): RailMemory | undefined {
  const [, state, width] = /^(open|collapsed)\.(\d{1,4})$/.exec(value ?? '') ?? []
  return state && width ? { open: state === 'open', width: clampWidth(Number(width)) } : undefined
}

export function writeRailCookie({ open, width }: RailMemory): void {
  document.cookie = `${RAIL_COOKIE}=${open ? 'open' : 'collapsed'}.${width}; path=/app; max-age=${A_YEAR}; samesite=lax`
}
