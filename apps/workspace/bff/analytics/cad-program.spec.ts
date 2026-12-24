import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { CAD_TELEMETRY, type CadTelemetry } from '@/lib/cad/machine-telemetry'
import { CAD_PROGRAM_MARK, cadProgramAround, noteCadProgramTelemetry } from './cad-program'
import { DISABLED_POSTHOG_CONFIG, buildPosthogInitOptions, scrubEvent } from './posthog'

const capture = (event: string, properties: Record<string, unknown> = {}) =>
  ({ uuid: 'u', event, properties }) as Parameters<typeof scrubEvent>[0]

const kept = (event: string, properties?: Record<string, unknown>): boolean => scrubEvent(capture(event, properties)) !== null

const SDK_RECORDINGS = ['$snapshot', '$autocapture', '$rageclick', '$dead_click', '$copy_autocapture', '$$heatmap']

const insideAt = (telemetry: CadTelemetry | null): void => {
  window.history.replaceState({}, '', '/app/cad?lang=de')
  noteCadProgramTelemetry(telemetry)
  window.history.replaceState({}, '', '/app/projects/p1/chat')
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState({}, '', '/app/projects')
})

afterEach(() => {
  delete (window as { CadHost?: unknown }).CadHost
  window.sessionStorage.clear()
})

describe('the workspace in a browser', () => {
  test('records as before: replay, clicks and the page title', () => {
    expect(cadProgramAround()).toBeNull()
    for (const event of SDK_RECORDINGS) expect(kept(event)).toBe(true)
    expect(scrubEvent(capture('$pageview', { $title: 'Plan' }))?.properties.$title).toBe('Plan')
  })

  test('a page that only looks like the one the program opens is not taken for it', () => {
    window.history.replaceState({}, '', '/app/cad')
    expect(cadProgramAround()).toBeNull()
  })
})

describe('the workspace inside the CAD program', () => {
  test('is known by the page the program opens, and stays known in that tab after the person moves on', () => {
    window.history.replaceState({}, '', '/app/cad?lang=en')
    expect(cadProgramAround()).toEqual({ telemetry: null })
    window.history.replaceState({}, '', '/app/projects/p1/chat')
    expect(cadProgramAround()).toEqual({ telemetry: null })
    expect(window.sessionStorage.getItem(CAD_PROGRAM_MARK)).not.toBeNull()
  })

  test('is known by the bridge the program hands over later', () => {
    ;(window as { CadHost?: unknown }).CadHost = {}
    expect(cadProgramAround()).toEqual({ telemetry: null })
  })

  test('never records a replay, a click or a heatmap, whatever its IT set', () => {
    for (const level of [...CAD_TELEMETRY, null]) {
      insideAt(level)
      for (const event of SDK_RECORDINGS) expect(kept(event), `${event} under ${level}`).toBe(false)
    }
  })

  test('starts no replay where the page knows the program at once', () => {
    window.history.replaceState({}, '', '/app/cad?lang=de')
    const options = buildPosthogInitOptions({ ...DISABLED_POSTHOG_CONFIG, sessionReplay: true, host: 'h', projectToken: 't' })
    expect(options.disable_session_recording).toBe(true)
  })

  test('under "on" sends usage and failures, without the page title, which can name a document', () => {
    insideAt('on')
    const page = scrubEvent(capture('$pageview', { $title: 'Plan.pln', $pathname: '/app/cad' }))
    expect(page?.properties).toEqual({ $pathname: '/app/cad' })
    expect(kept('cad_palette_opened')).toBe(true)
    expect(kept('$exception', { $exception_list: [{ type: 'Error', value: 'boom' }] })).toBe(true)
  })

  test('under "errors" sends failures only', () => {
    insideAt('errors')
    expect(kept('$pageview')).toBe(false)
    expect(kept('chat_message_sent')).toBe(false)
    expect(kept('cad_palette_problem')).toBe(true)
    expect(kept('$exception', { $exception_list: [{ type: 'Error', value: 'boom' }] })).toBe(true)
  })

  test('under "off" sends nothing at all', () => {
    insideAt('off')
    for (const event of ['$pageview', '$identify', 'cad_palette_problem', '$exception']) expect(kept(event)).toBe(false)
  })

  test('before the program said what its IT set, sends failures only, and keeps a level once told', () => {
    insideAt(null)
    expect(kept('$pageview')).toBe(false)
    expect(kept('cad_palette_problem')).toBe(true)
    noteCadProgramTelemetry('off')
    noteCadProgramTelemetry(null)
    expect(kept('cad_palette_problem')).toBe(false)
  })
})
