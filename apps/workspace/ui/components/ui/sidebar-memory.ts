export const SIDEBAR_FOLDED_KEY = 'sidebar.collapsed'
export const SIDEBAR_WIDTH_KEY = 'sidebar.width'

export const SIDEBAR_WIDTH = 272
export const SIDEBAR_WIDTH_MIN = 200
export const SIDEBAR_WIDTH_MAX = 420

export interface SidebarMemory {
  open: boolean
  width: number
}

export function clampWidth(value: number): number {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(value)))
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage unavailable (privacy mode): the choice holds for this page only.
  }
}

export function readSidebarMemory(): SidebarMemory {
  const width = read(SIDEBAR_WIDTH_KEY)?.trim()
  const parsed = width ? Number(width) : Number.NaN
  return {
    open: read(SIDEBAR_FOLDED_KEY) !== 'true',
    width: Number.isFinite(parsed) ? clampWidth(parsed) : SIDEBAR_WIDTH,
  }
}

export const rememberFolded = (folded: boolean): void => write(SIDEBAR_FOLDED_KEY, String(folded))
export const rememberWidth = (width: number): void => write(SIDEBAR_WIDTH_KEY, String(width))

/** Runs in `<head>`: the server draws the sidebar open and at its own width, so the page beside it would jump once React has read what this browser keeps. */
export const SIDEBAR_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=localStorage,w=parseFloat(s.getItem("${SIDEBAR_WIDTH_KEY}"));if(s.getItem("${SIDEBAR_FOLDED_KEY}")==="true")d.setAttribute("data-sidebar-folded","");if(isFinite(w))d.style.setProperty("--sidebar-width-kept",Math.min(${SIDEBAR_WIDTH_MAX},Math.max(${SIDEBAR_WIDTH_MIN},Math.round(w)))+"px")}catch(e){}})()`
