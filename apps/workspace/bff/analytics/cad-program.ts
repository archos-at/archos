import { CAD_PAGE_PATH, PROGRAM_LANGUAGE_PARAMETER } from '@/lib/cad/program-page'
import { CAD_TELEMETRY, telemetryAllows, type CadTelemetry } from '@/lib/cad/machine-telemetry'

export const CAD_PROGRAM_MARK = 'cad-program-telemetry'
const UNTOLD = 'untold'

export interface CadProgramAround {
  telemetry: CadTelemetry | null
}

const SDK_EVENTS_KEPT_INSIDE: ReadonlySet<string> = new Set([
  '$pageview',
  '$pageleave',
  '$exception',
  '$web_vitals',
  '$identify',
  '$groupidentify',
  '$set',
  '$opt_in',
])

const FAILURES: ReadonlySet<string> = new Set(['$exception', 'cad_palette_problem'])

const sessionStore = (): Storage | null => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

const levelOf = (kept: string | null): CadTelemetry | null => CAD_TELEMETRY.find((level) => level === kept) ?? null

export const openedByTheProgram = ({ pathname, search }: Pick<Location, 'pathname' | 'search'>): boolean =>
  pathname === CAD_PAGE_PATH && new URLSearchParams(search).has(PROGRAM_LANGUAGE_PARAMETER)

export function cadProgramAround(): CadProgramAround | null {
  if (typeof window === 'undefined') return null
  const store = sessionStore()
  const kept = store?.getItem(CAD_PROGRAM_MARK) ?? null
  if (kept !== null) return { telemetry: levelOf(kept) }
  if (!('CadHost' in window) && !openedByTheProgram(window.location)) return null
  store?.setItem(CAD_PROGRAM_MARK, UNTOLD)
  return { telemetry: null }
}

export function noteCadProgramTelemetry(telemetry: CadTelemetry | null): void {
  const store = sessionStore()
  if (telemetry) store?.setItem(CAD_PROGRAM_MARK, telemetry)
  else if (store?.getItem(CAD_PROGRAM_MARK) == null) store?.setItem(CAD_PROGRAM_MARK, UNTOLD)
}

export function keptInsideCadProgram(event: string, telemetry: CadTelemetry | null): boolean {
  if (event.startsWith('$') && !SDK_EVENTS_KEPT_INSIDE.has(event)) return false
  return telemetryAllows(telemetry ?? 'errors', FAILURES.has(event) ? 'failure' : 'usage')
}

export const withoutPageTitle = <T extends Record<string, unknown>>(properties: T): T =>
  Object.fromEntries(Object.entries(properties).filter(([key]) => key !== '$title' && key !== 'title')) as T
