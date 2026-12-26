const KEPT_AS = { folded: 'sidebar.collapsed', width: 'sidebar.width' } as const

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
  const width = read(KEPT_AS.width)?.trim()
  const parsed = width ? Number(width) : Number.NaN
  return {
    open: read(KEPT_AS.folded) !== 'true',
    width: Number.isFinite(parsed) ? clampWidth(parsed) : SIDEBAR_WIDTH,
  }
}

export const rememberFolded = (folded: boolean): void => write(KEPT_AS.folded, String(folded))
export const rememberWidth = (width: number): void => write(KEPT_AS.width, String(width))

/** Runs in `<head>`: the server draws the sidebar open and at its own width, so the page beside it would jump once React has read what this browser keeps. */
export const SIDEBAR_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=localStorage,w=parseFloat(s.getItem("${KEPT_AS.width}"));if(s.getItem("${KEPT_AS.folded}")==="true")d.setAttribute("data-sidebar-folded","");if(isFinite(w))d.style.setProperty("--sidebar-width-kept",Math.min(${SIDEBAR_WIDTH_MAX},Math.max(${SIDEBAR_WIDTH_MIN},Math.round(w)))+"px")}catch(e){}})()`
