import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID } from '@/app/dev/_fixtures/cad'
import { markOnModel, viewOf } from '@/app/dev/_fixtures/cad-marks'
import { connection } from '@/app/dev/_fixtures/cad-scenes'
import { CadClientProvider, OpenModelProvider } from '@/features/cad'
import { useShownStore } from '@/features/cad/hooks/shown-element'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { render } from '@/test-utils'
import { OpenModelMarks } from './OpenModelMarks'

vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ switchToOrganization: vi.fn(), user: null, loading: false }),
  useAccessToken: () => ({}),
}))

const WALL = '2O2Fr$t4X7Zf8NOew3AAAA'
const asked: string[] = []

function serve(marks: unknown[], nextCursor: string | null = null) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    asked.push(url)
    if (url.includes('/viewpoint'))
      return Response.json({ viewpoint: viewOf('mark-1', [WALL]) })
    return Response.json({ marks, issues: [], nextCursor })
  })
}

function draw() {
  const client = fakeCadClient({ connection: connection() })
  const show = vi.spyOn(client, 'show')
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <CadClientProvider value={client}>
        <OpenModelProvider projectId={PROJECT_ID}>
          <OpenModelMarks projectId={PROJECT_ID} />
        </OpenModelProvider>
      </CadClientProvider>
    </AppConfigProvider>
  )
  return show
}

beforeEach(() => {
  asked.length = 0
  useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null })
})
afterEach(() => vi.restoreAllMocks())

test('says how many are open on the model, and one press shows an entry in the CAD program', async () => {
  serve([markOnModel(1), markOnModel(2, { selectionCount: 0 })])
  const show = draw()
  fireEvent.click(await screen.findByRole('button', { name: /2 open annotations on the model/ }))
  expect(asked[0]).toContain('anchor=view')
  const [first, second] = screen.getAllByRole('listitem')
  await waitFor(() => expect(first.querySelector('button')).not.toBeNull())
  fireEvent.click(first.querySelector('button')!)
  await waitFor(() => expect(show.mock.calls[0]?.[1].groups[0].ifcGlobalIds).toEqual([WALL]))
  expect(second.querySelector('button')).toBeNull()
  expect(second.querySelector('a')?.getAttribute('href')).toContain('mark=mark-2')
})

test('says that there are more than it read', async () => {
  serve([markOnModel(1)], 'more')
  draw()
  expect(await screen.findByText(/1\+? open annotation/)).toBeInTheDocument()
})

test('says nothing where nothing is open', async () => {
  serve([])
  draw()
  await waitFor(() => expect(asked.length).toBeGreaterThan(0))
  await act(async () => undefined)
  expect(screen.queryByTestId('open-model-marks')).not.toBeInTheDocument()
})
