import { describe, expect, it, vi, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useProjectRuleFacts } from './use-bim-model'

function stubProfile(body: unknown, ok = true): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }))
  )
}

describe('useProjectRuleFacts', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the facts the catalogue needs', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: 4 }, 'uses@bldg1': { value: ['residential'] } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.buildingClass).toBe(4))
    expect(result.current.mainUse).toBe('residential')
    expect(result.current.missing).toEqual([])
  })

  it('accepts a Gebäudeklasse the profile stored as a string', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: '3' } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.buildingClass).toBe(3))
  })

  it('refuses a Gebäudeklasse outside 1–5 rather than clamping it', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: 9 } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.buildingClass).toBeNull()
    expect(result.current.missing).toContain('buildingClass')
  })

  it('reads the canonical GK form the brief actually stores', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: 'GK4' } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.buildingClass).toBe(4))
    expect(result.current.missing).not.toContain('buildingClass')
  })

  it('refuses a Gebäudeklasse it cannot read', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: 'Klasse vier' } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.buildingClass).toBeNull()
    expect(result.current.missing).toContain('buildingClass')
  })

  it('treats a building without uses as one whose main use is absent', async () => {
    stubProfile({ facts: { 'uses@bldg1': { value: [] } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.mainUse).toBeNull()
    expect(result.current.missing).toContain('mainUse')
  })

  it('names no gap at all until the brief has actually been read', async () => {
    stubProfile({ facts: { 'building_class@bldg1': { value: 'GK4' }, 'uses@bldg1': { value: ['residential'] } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))

    expect(result.current.ready).toBe(false)
    expect(result.current.missing).toEqual([])

    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.missing).toEqual([])
  })

  it('reads no fact of a building from a name the intake does not write', async () => {
    stubProfile({ facts: { building_class: { value: 4 }, main_use: { value: 'residential' } } })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.missing).toEqual(['buildingClass', 'mainUse'])
  })

  it('names both gaps when the profile carries neither', async () => {
    stubProfile({ facts: {} })
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.failed).toBe(false)
    expect(result.current.missing).toEqual(['buildingClass', 'mainUse'])
  })

  it('reports a profile it could not READ as that, not as a brief with gaps', async () => {
    stubProfile({}, false)
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.failed).toBe(true)
    expect(result.current.missing).toEqual([])
    expect(result.current.buildingClass).toBeNull()
  })

  it('clears the failure when the retry succeeds', async () => {
    stubProfile({}, false)
    const { result } = renderHook(() => useProjectRuleFacts('p1'))
    await waitFor(() => expect(result.current.failed).toBe(true))

    stubProfile({ facts: { 'building_class@bldg1': { value: 'GK4' } } })
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.buildingClass).toBe(4))
    expect(result.current.failed).toBe(false)
  })

  it('fetches nothing without a project', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderHook(() => useProjectRuleFacts(null))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is settled immediately when there is no project', () => {
    const { result } = renderHook(() => useProjectRuleFacts(null))

    expect(result.current.ready).toBe(true)
  })
})
