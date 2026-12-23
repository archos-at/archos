import { act, fireEvent, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { readWorkMode } from '@/adapters/api/work-mode-client'
import { fakeCadClient, PROJECT_ID, sceneNamed, type SceneName } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { useChatStore } from '@/features/chat/store'
import { lookAgain } from '@/features/work-mode/hooks/use-work-mode'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { render, screen } from '@/test-utils'
import { CadClientProvider, OpenModelProvider, type CadClient } from '@/features/cad'
import type { FiledModel } from '@/lib/cad/states/state-wire'
import { ColoursInProgram, FiledModelStarters, ModelStart, ModelStarters } from './ModelStarters'

vi.mock('@/adapters/api/work-mode-client', () => ({ readWorkMode: vi.fn(), saveWorkMode: vi.fn() }))

const send = vi.fn()
beforeEach(() => {
  send.mockClear()
  useChatStore.setState({ chatSendFn: send })
})

test('one press asks about the open model, by its name', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button')).toHaveLength(3)
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toContain('Lindengasse')
})

test('starts with one thing to see, one to check and one to change, and says who decides', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Colour walls', 'Check model', 'Number doors'])
  expect(screen.getByText('Only what you confirm is changed.')).toBeTruthy()
})

test('says what happens right away to a person who has safe work done without asking', async () => {
  vi.mocked(readWorkMode).mockResolvedValue({ mode: 'report', allowed: true })
  act(lookAgain)
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(await screen.findByText(/Safe work is done right away/)).toBeTruthy()
  expect(screen.queryByText('Only what you confirm is changed.')).toBeNull()
})

test('says what is selected and starts with it', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: { count: 4, guids: [], types: { Wall: 4 } } }} />)
  expect(screen.getByTestId('model-starters').textContent).toMatch(/4 walls/i)
  expect(screen.getAllByRole('button')).toHaveLength(3)
})

const FILED: FiledModel = { name: 'Haus.pln', documentId: 'doc-1', at: '2026-12-23T12:20:00Z', by: 'Anna Berger', sharing: 'on', switchedOff: null }

test('names the copy in the project to somebody who has no model open, and answers from it', () => {
  render(<ModelStart projectId="p1" filed={FILED}>the project itself</ModelStart>)
  const start = screen.getByTestId('filed-model-starters')
  expect(start.textContent).toMatch(/Haus\.pln.*Anna Berger/)
  expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toContain('doc-1')
  fireEvent.click(screen.getByRole('button', { name: 'Rooms and areas' }))
  expect(send.mock.calls[0][0]).toContain('Haus.pln')
  expect(screen.getByText('the project itself')).toBeTruthy()
})

test('calls the copy the last one once copying is off, and says since when and by whom', () => {
  const switchedOff = { at: '2026-12-23T13:51:00Z', by: 'Ben Huber' }
  const { rerender } = render(<FiledModelStarters projectId="p1" model={{ ...FILED, sharing: 'paused', switchedOff }} />)
  const start = screen.getByTestId('filed-model-starters')
  expect(start.textContent).toMatch(/Last version: .+, Anna Berger.*Copying switched off .+, Ben Huber/)
  rerender(<FiledModelStarters projectId="p1" model={{ ...FILED, sharing: 'off' }} />)
  expect(start.textContent).not.toContain('Current version')
})

test('offers a question about the copy what the copy answers, and says that the open Archicad is not asked', () => {
  render(<FiledModelStarters projectId="p1" model={FILED} isNamedAbove />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Overview', 'Rooms and areas'])
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText(/not from the Archicad open right now/)).toBeTruthy()
})

test('ends the colours an earlier chat left over the drawing', async () => {
  const show = vi.fn((..._asked: unknown[]) => Promise.resolve({ shown: 0, notFound: 0 }))
  render(
    <CadClientProvider value={{ show } as unknown as CadClient}>
      <ColoursInProgram projectId="p1" projectKey="key" />
    </CadClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove colours' }))
  await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
  expect(show.mock.calls[0][0]).toBe('p1')
  expect(show.mock.calls[0][1]).toMatchObject({ mode: 'clear', projectKey: 'key' })
})

function Inside({ scene, children }: { scene: SceneName; children: ReactNode }) {
  const isPlaced = useSceneHost(sceneNamed(scene))
  return (
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <CadClientProvider value={fakeCadClient(sceneNamed(scene))}>
        {isPlaced && <OpenModelProvider projectId={PROJECT_ID}>{children}</OpenModelProvider>}
      </CadClientProvider>
    </AppConfigProvider>
  )
}

test('inside the program the tiles have their place while the model is looked for, and stand in it once it is there', async () => {
  const start = <ModelStart projectId={PROJECT_ID}>the project itself</ModelStart>
  const { unmount } = render(<Inside scene="connecting">{start}</Inside>)
  const place = await screen.findByTestId('model-start-place')
  expect(place.className).toContain('invisible')
  expect(place.querySelectorAll('button')).toHaveLength(3)
  expect(screen.getByText('Looking for your model').className).toContain('visible')
  expect(screen.queryByText('the project itself')).toBeNull()
  unmount()

  render(<Inside scene="linked">{start}</Inside>)
  await waitFor(() => expect(screen.getByTestId('model-start-place').className).not.toContain('invisible'))
  expect(screen.queryByText('Looking for your model')).toBeNull()
})
