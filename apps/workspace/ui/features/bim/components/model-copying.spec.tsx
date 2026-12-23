import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, SCENES } from '@/app/dev/_fixtures/cad'
import { CadClientProvider } from '@/features/cad/hooks/client-context'
import type { CadClient } from '@/features/cad/lib/client'
import { I18nProvider } from '@/i18n'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { ModelCopying } from './model-copying'

const shared: CadSharedModelView = {
  id: 'm1',
  name: 'Haus B',
  documentId: 'doc-1',
  standing: {
    newest: { at: '2026-12-01T10:00:00.000Z', by: 'Anna' },
    copying: { kind: 'on', since: '2026-11-01T08:00:00.000Z' },
    answers: { kind: 'newest' },
  },
  current: true,
}
const paused: CadSharedModelView = { ...shared, standing: { ...shared.standing, copying: { kind: 'paused', since: '2026-12-02T09:00:00.000Z', by: 'Anna' } } }
const listed = vi.hoisted(() => ({ models: [] as unknown[] }))
vi.mock('@/adapters/api/model-states-client', () => ({
  listProjectModels: () => Promise.resolve(listed.models),
  readModelSharing: () => Promise.resolve(true),
}))

const draw = (mayChange: boolean, pause: CadClient['pause'] = vi.fn()) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <CadClientProvider value={{ ...fakeCadClient(SCENES['browser-new']), pause }}>
        <ModelCopying projectId="p1" documentId="doc-1" mayChange={mayChange} />
      </CadClientProvider>
    </I18nProvider>
  )

beforeEach(() => {
  listed.models = [shared]
})

describe('the copying of a model, at the model itself', () => {
  it('is switched off in place, and then says what the office still sees', async () => {
    const pause = vi.fn<CadClient['pause']>(() => Promise.resolve([paused]))
    draw(true, pause)
    fireEvent.click(await screen.findByRole('switch'))
    await waitFor(() => expect(screen.getByText(/sehen dort weiterhin alle/)).toBeInTheDocument())
    expect(pause).toHaveBeenCalledExactlyOnceWith('p1', 'm1', true)
  })

  it('says at once wherever the page shows the model that it was switched off', async () => {
    draw(true, () => Promise.resolve([paused]))
    draw(false)
    await waitFor(() => expect(screen.getAllByText(/wer Zugang zum Projekt hat/)).toHaveLength(2))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(screen.getAllByText(/sehen dort weiterhin alle/)).toHaveLength(2))
  })

  it('shows on an open page that somebody else has switched it off', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      draw(true)
      expect(await screen.findByRole('switch')).toBeChecked()
      listed.models = [paused]
      await act(() => vi.advanceTimersByTimeAsync(31_000))
      expect(screen.getByRole('switch')).not.toBeChecked()
    } finally {
      vi.useRealTimers()
    }
  })

  it('explains itself without a switch to somebody who may not change it', async () => {
    draw(false)
    expect(await screen.findByText(/wer Zugang zum Projekt hat/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('says so when switching failed', async () => {
    draw(true, () => Promise.reject(new TypeError('fetch failed')))
    fireEvent.click(await screen.findByRole('switch'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('is not there for a file nobody has open in the program', async () => {
    listed.models = []
    draw(true)
    await Promise.resolve()
    expect(screen.queryByTestId('model-copying')).toBeNull()
  })
})
