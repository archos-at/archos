import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CadTelemetry } from '@/lib/cad/machine-telemetry'
import type { HostState, HostStatus } from '../lib/host'
import { paletteStepOf } from '../lib/palette-steps'
import type { Station } from '../lib/station'
import type { CadHostState } from './use-cad-host'

const posthog = vi.hoisted(() => ({
  capturePosthog: vi.fn(),
  capturePosthogException: vi.fn(),
  stopPosthogReplay: vi.fn(),
}))
vi.mock('@/lib/analytics/posthog', () => posthog)

const { AddonProblem, resetPaletteJourneyForTests, usePaletteJourney } = await import('./use-palette-journey')

const status = (state: HostState, over: Partial<HostStatus> = {}): HostStatus => ({
  state,
  organizationName: 'Büro Nord',
  openProject: 'Haus am See.pln',
  reason: null,
  telemetry: 'on',
  ...over,
})
const inside = (said: HostStatus | null): CadHostState => ({ looked: true, inside: true, status: said })
const waiting = (kind: Extract<Station, { name: string | null }>['kind']): Station => ({ kind, name: null })
const linked: Station = {
  kind: 'linked',
  projectId: 'p1',
  model: { projectName: 'Haus am See' } as Extract<Station, { kind: 'linked' }>['model'],
}
const events = (): string[] => posthog.capturePosthog.mock.calls.map(([event]) => event as string)

beforeEach(() => {
  vi.clearAllMocks()
  resetPaletteJourneyForTests()
  window.sessionStorage.clear()
})

describe('what the palette tells of itself', () => {
  it('says nothing in a browser', () => {
    renderHook(() => usePaletteJourney({ looked: true, inside: false, status: null }, waiting('signed-out'), 'on'))
    expect(posthog.capturePosthog).not.toHaveBeenCalled()
    expect(posthog.stopPosthogReplay).not.toHaveBeenCalled()
  })

  it('stops replay, keeps the level its IT set, and says it was opened once the program told that level', () => {
    const { rerender } = renderHook(({ said }) => usePaletteJourney(inside(said), linked, 'on'), {
      initialProps: { said: status('starting', { telemetry: null }) as HostStatus | null },
    })
    expect(posthog.stopPosthogReplay).toHaveBeenCalled()
    expect(events()).toEqual([])
    rerender({ said: status('connected', { telemetry: 'errors' as CadTelemetry }) })
    rerender({ said: status('connected', { telemetry: 'on' as CadTelemetry }) })
    renderHook(() => usePaletteJourney(inside(status('connected')), linked, 'on'))
    expect(posthog.capturePosthog.mock.calls).toEqual([['cad_palette_opened', { state: 'connected' }]])
    expect(window.sessionStorage.getItem('cad-program-telemetry')).toBe('on')
  })

  it('keeps to the office where it allows less than the IT, and tells nothing but failures until the office is known', () => {
    const { rerender } = renderHook(({ office }) => usePaletteJourney(inside(status('connected')), linked, office), {
      initialProps: { office: null as CadTelemetry | null },
    })
    expect(events()).toEqual([])
    expect(window.sessionStorage.getItem('cad-program-telemetry')).toBe('untold')
    rerender({ office: 'errors' })
    expect(window.sessionStorage.getItem('cad-program-telemetry')).toBe('errors')
    rerender({ office: 'off' })
    expect(window.sessionStorage.getItem('cad-program-telemetry')).toBe('off')
  })

  it('tells a signed-out palette once while it stays so, and again after it was at work in between', () => {
    const { rerender } = renderHook(({ station }) => usePaletteJourney(inside(status('connected')), station, 'on'), {
      initialProps: { station: waiting('signed-out') },
    })
    rerender({ station: waiting('loading') })
    rerender({ station: waiting('signed-out') })
    rerender({ station: linked })
    rerender({ station: waiting('signed-out') })
    expect(events().filter((event) => event === 'cad_palette_signed_out')).toHaveLength(2)
  })

  it('names what the add-on reports as a failure, grouped by its reason, and never the model or the office', () => {
    renderHook(() =>
      usePaletteJourney(inside(status('problem', { reason: 'connector_missing' })), waiting('missing'), 'on')
    )
    expect(posthog.capturePosthog).toHaveBeenCalledWith('cad_palette_problem', {
      kind: 'missing',
      reason: 'connector_missing',
    })
    const [[error, properties]] = posthog.capturePosthogException.mock.calls
    expect(error).toBeInstanceOf(AddonProblem)
    expect(properties).toMatchObject({ $exception_fingerprint: 'cad|addon|connector_missing', source: 'cad-addon' })
    expect(JSON.stringify(posthog.capturePosthog.mock.calls)).not.toMatch(/Haus|Büro/)
  })
})

describe('the step a palette is at', () => {
  it('tells the network from the workspace, and a problem by kind', () => {
    expect(paletteStepOf(waiting('offline'), null)).toEqual({ event: 'cad_palette_offline', because: 'no_network' })
    expect(paletteStepOf(waiting('unreachable'), null)).toEqual({ event: 'cad_palette_offline', because: 'workspace_unreachable' })
    expect(paletteStepOf(waiting('stopped'), null)).toEqual({ event: 'cad_palette_problem', kind: 'stopped', reason: null })
    for (const kind of ['loading', 'connecting', 'asking', 'other-office', 'no-model'] as const)
      expect(paletteStepOf(waiting(kind), null)).toBeNull()
    expect(paletteStepOf(linked, null)).toBeNull()
  })

  it('passes on only a reason code the add-on gave for its own problem', () => {
    const problem = (reason: string) => paletteStepOf(waiting('trouble'), status('problem', { reason }))
    expect(problem('bridge_failed')).toMatchObject({ reason: 'bridge_failed' })
    expect(problem('C:\\Users\\anna\\Haus.pln')).toMatchObject({ reason: null })
    expect(problem('Something broke here')).toMatchObject({ reason: null })
    expect(paletteStepOf(waiting('trouble'), status('connected', { reason: 'bridge_failed' }))).toMatchObject({ reason: null })
  })
})
