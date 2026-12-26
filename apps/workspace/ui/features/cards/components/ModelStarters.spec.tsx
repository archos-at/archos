import { fireEvent, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID, sceneNamed, type SceneName } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { useChatStore } from '@/features/chat/store'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { render, screen } from '@/test-utils'
import { CadClientProvider, OpenModelProvider } from '@/features/cad'
import type { FiledModel } from '@/lib/cad/states/state-wire'
import { FiledModelStarters, ModelStart, ModelStarters } from './ModelStarters'

const send = vi.fn()
let address = ''
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useSearchParams: () => new URLSearchParams(address) }))
beforeEach(() => {
  send.mockClear()
  address = ''
  useChatStore.setState({ chatSendFn: send })
})

test('one press asks about the open model, by its name', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button')).toHaveLength(5)
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toContain('Lindengasse')
})

test('starts with one thing to see, one to check and one to change, and says who decides', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Colour walls', 'Check model', 'Number doors', 'Update lists', 'Set stamps'])
  expect(screen.getByText('Only what you confirm is changed.')).toBeTruthy()
})

test('says what is selected and starts with it', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: { count: 4, guids: [], types: { Wall: 4 } } }} />)
  expect(screen.getByTestId('model-starters').textContent).toMatch(/4 walls/i)
  expect(screen.getAllByRole('button')).toHaveLength(5)
})

const FILED: FiledModel = {
  name: 'Haus.pln',
  documentId: 'doc-1',
  standing: {
    newest: { at: '2026-12-23T12:20:00Z', by: 'Anna Berger' },
    copying: { kind: 'on', since: '2026-11-01T08:00:00Z' },
    answers: { kind: 'newest' },
  },
}
const copying = (copying: FiledModel['standing']['copying']): FiledModel => ({ ...FILED, standing: { ...FILED.standing, copying } })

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
  const paused = copying({ kind: 'paused', since: '2026-12-23T13:51:00Z', by: 'Ben Huber' })
  const { rerender } = render(<FiledModelStarters projectId="p1" model={paused} />)
  const start = screen.getByTestId('filed-model-starters')
  expect(start.textContent).toMatch(/Last version: .+, Anna Berger.*Copying switched off .+, Ben Huber/)
  rerender(<FiledModelStarters projectId="p1" model={copying({ kind: 'office-off' })} />)
  expect(start.textContent).not.toContain('Current version')
})

test('offers a question about the copy what the copy answers, and says that the open Archicad is not asked', () => {
  render(<FiledModelStarters projectId="p1" model={FILED} isNamedAbove />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Overview', 'Rooms and areas'])
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText(/not from the Archicad open right now/)).toBeTruthy()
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
  expect(place.querySelectorAll('button')).toHaveLength(5)
  expect(screen.getByText('Checking the connection to Archicad').className).toContain('visible')
  expect(screen.queryByText('the project itself')).toBeNull()
  unmount()

  render(<Inside scene="linked">{start}</Inside>)
  await waitFor(() => expect(screen.getByTestId('model-start-place').className).not.toContain('invisible'))
  expect(screen.queryByText('Checking the connection to Archicad')).toBeNull()
})

test('inside the program a linked model offers the one way to the switches, under the name the connect dialog and their heading use', async () => {
  render(
    <Inside scene="linked">
      <ModelStart projectId={PROJECT_ID}>the project itself</ModelStart>
    </Inside>
  )
  const way = await screen.findByRole('link', { name: 'Settings for copying to the project' })
  expect(way.getAttribute('href')).toBe('/app/profile#cad-copying')
})

const startInside = () => (
  <Inside scene="linked">
    <ModelStart projectId={PROJECT_ID}>the project itself</ModelStart>
  </Inside>
)

test('an item of the program’s own menu asks once what the tile of that name asks, in the new chat', async () => {
  address = 'new=1&task=stamps'
  const { rerender } = render(startInside())
  const tile = await screen.findByRole('button', { name: 'Set stamps' })
  await waitFor(() => expect(screen.getByTestId('model-start-place').className).not.toContain('invisible'))
  expect(send).not.toHaveBeenCalled()

  address = 'task=stamps'
  rerender(startInside())
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
  rerender(startInside())
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toBe(tile.title)
})

test('a link with a task asks nothing in a browser, nor does a task nobody knows', async () => {
  address = 'task=stamps'
  render(<ModelStart projectId="p1" filed={FILED}>the project itself</ModelStart>)
  expect(send).not.toHaveBeenCalled()

  address = 'task=delete-everything'
  render(startInside())
  await screen.findByRole('button', { name: 'Set stamps' })
  expect(send).not.toHaveBeenCalled()
})
