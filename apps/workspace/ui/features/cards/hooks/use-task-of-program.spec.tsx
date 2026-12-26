/**
 * @vitest-environment happy-dom
 */

import type { JSX } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID, sceneNamed } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { useChatStore } from '@/features/chat/store'
import { CadClientProvider, OpenModelProvider } from '@/features/cad'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { render, screen, waitFor } from '@/test-utils'
import { ModelStart } from '../components/ModelStarters'
import { useTaskOfProgram } from './use-task-of-program'

let address = ''
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useSearchParams: () => new URLSearchParams(address) }))

const send = vi.fn()
beforeEach(() => {
  send.mockClear()
  useChatStore.setState({ chatSendFn: send })
})

/** As the chat page: the start stands in it twice, for a narrow and for a wide window. */
function Chat(): JSX.Element {
  useTaskOfProgram()
  return (
    <>
      <ModelStart projectId={PROJECT_ID}>the project itself</ModelStart>
      <ModelStart projectId={PROJECT_ID}>the project itself</ModelStart>
    </>
  )
}

function InProgram(): JSX.Element | null {
  const scene = sceneNamed('linked')
  return useSceneHost(scene) ? (
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <CadClientProvider value={fakeCadClient(scene)}>
        <OpenModelProvider projectId={PROJECT_ID} office={scene.office}>
          <Chat />
        </OpenModelProvider>
      </CadClientProvider>
    </AppConfigProvider>
  ) : null
}

const modelIsThere = () => waitFor(() => expect(screen.getAllByTestId('model-start-place')[0].className).not.toContain('invisible'))

test('waits for the new chat, then asks once what the tile of that name asks', async () => {
  address = 'new=1&task=stamps'
  const { rerender } = render(<InProgram />)
  await modelIsThere()
  expect(send).not.toHaveBeenCalled()

  address = 'task=stamps'
  rerender(<InProgram />)
  await waitFor(() => expect(send).toHaveBeenCalled())
  rerender(<InProgram />)
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toBe(screen.getAllByRole('button', { name: 'Set stamps' })[0].title)
})

test('asks nothing for a task nobody knows', async () => {
  address = 'task=delete-everything'
  render(<InProgram />)
  await modelIsThere()
  expect(send).not.toHaveBeenCalled()
})

test('a link with a task asks nothing outside the program', () => {
  address = 'task=stamps'
  render(<Chat />)
  expect(send).not.toHaveBeenCalled()
})
