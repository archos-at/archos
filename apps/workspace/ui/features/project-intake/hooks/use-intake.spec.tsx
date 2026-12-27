import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { INTAKE_READING, INTAKE_READY, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import { intakeDecisionsRequestSchema, MAX_INTAKE_DECISIONS } from '@/lib/project-intake/types'
import { INTAKE_POLL_MS, useIntake } from './use-intake'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const client = {
  get: vi.fn<ProjectIntakeClient['get']>(),
  start: vi.fn<ProjectIntakeClient['start']>(),
  decide: vi.fn<ProjectIntakeClient['decide']>(),
  changeBuilding: vi.fn<ProjectIntakeClient['changeBuilding']>(),
  complete: vi.fn<ProjectIntakeClient['complete']>(),
  saveStep: vi.fn<ProjectIntakeClient['saveStep']>(),
}
const ID = INTAKE_READY.projectId

const mount = (initial = INTAKE_READY) => renderHook(() => useIntake({ projectId: ID, initial, client }))

describe('useIntake', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => vi.useRealTimers())

  it('keeps the last good view and says it is stale when a poll fails', async () => {
    client.get.mockRejectedValue(new Error('offline'))
    const { result } = mount(INTAKE_READING)

    await act(() => vi.advanceTimersByTimeAsync(INTAKE_POLL_MS))

    expect(result.current.view).toBe(INTAKE_READING)
    expect(result.current.stale).toBe(true)

    client.get.mockResolvedValue(INTAKE_READY)
    await act(() => vi.advanceTimersByTimeAsync(INTAKE_POLL_MS))
    expect(result.current.stale).toBe(false)
  })

  it('says how many decisions were not taken, and still shows the review after them', async () => {
    client.decide.mockResolvedValue({
      results: [
        { key: 'a', ok: true },
        { key: 'b', ok: false, reason: 'dismissed' },
        { key: 'c', ok: false },
      ],
      intake: INTAKE_WAITING,
    })
    const { result } = mount()

    let ok = true
    await act(async () => {
      ok = await result.current.decide([{ key: 'a', action: 'confirm' }])
    })

    expect(ok).toBe(false)
    expect(result.current.view).toBe(INTAKE_WAITING)
    expect(toast.error).toHaveBeenCalledWith('2 decisions were not taken.')
  })

  it('sends more decisions than one call takes in several, one after the other', async () => {
    client.decide.mockImplementation(async (_project, decisions) => {
      intakeDecisionsRequestSchema.parse({ decisions })
      return { results: decisions.map(({ key }) => ({ key, ok: key !== 'key_70' })), intake: INTAKE_WAITING }
    })
    const { result } = mount()
    const decisions = Array.from({ length: MAX_INTAKE_DECISIONS * 2 + 5 }, (_, index) => ({ key: `key_${index}`, action: 'confirm' as const }))

    let ok = true
    await act(async () => {
      ok = await result.current.decide(decisions)
    })

    expect(client.decide.mock.calls.flatMap(([, sent]) => sent)).toEqual(decisions)
    expect(result.current.view).toBe(INTAKE_WAITING)
    expect(ok).toBe(false)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('1 decision was not taken.')
  })

  it('says a failed call failed, and leaves the view alone', async () => {
    client.decide.mockRejectedValue(new Error('500'))
    const { result } = mount()

    let ok = true
    await act(async () => {
      ok = await result.current.decide([{ key: 'a', action: 'unknown' }])
    })

    expect(ok).toBe(false)
    expect(result.current.view).toBe(INTAKE_READY)
    expect(toast.error).toHaveBeenCalledWith('That did not work. Please try again.')
    expect(result.current.busy).toBe(false)
  })

  it('starts a reading of what is new and shows the review it answers with', async () => {
    client.start.mockResolvedValue(INTAKE_READING)
    const { result } = mount()

    await act(async () => result.current.reread())

    expect(client.start).toHaveBeenCalledWith(ID, { scope: 'new' })
    expect(result.current.view).toBe(INTAKE_READING)
  })

  it('says so when the review could not be finished', async () => {
    client.complete.mockRejectedValue(new Error('403'))
    const { result } = mount()

    let ok = true
    await act(async () => {
      ok = await result.current.complete()
    })

    expect(ok).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('We could not finish the setup.')
  })
})
