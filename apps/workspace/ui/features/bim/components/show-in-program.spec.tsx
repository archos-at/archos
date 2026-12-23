import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, model, PROJECT_ID } from '@/app/dev/_fixtures/cad'
import { connection, type CadScene } from '@/app/dev/_fixtures/cad-scenes'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { CadClientProvider, CadOfficeProvider, OpenModelHere, type CadClient, type CadOffice } from '@/features/cad'
import { useShownStore } from '@/features/cad/hooks/shown-element'
import type { AnnotationView } from '@/lib/annotations/types'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { render } from '@/test-utils'
import type { BimViewerElement } from '../lib/model-index'
import { PillNote, PillShow, ShowLink, ShowMark, useMenuWithShow } from './show-in-program'

vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ switchToOrganization: vi.fn(), user: null, loading: false }),
  useAccessToken: () => ({}),
}))

const OFFICE: CadOffice = { name: 'Berger Architekten', organizations: [], canCreateProjects: false, managesOffice: false }
const WALL = '2O2Fr$t4X7Zf8NOew3AAAA'
const DOOR = '2O2Fr$t4X7Zf8NOew3BBBB'

function draw(children: ReactNode, scene: CadScene = { connection: connection() }, office: CadOffice | null = OFFICE) {
  const client: CadClient = fakeCadClient(scene)
  const asked = vi.spyOn(client, 'connection')
  const show = vi.spyOn(client, 'show')
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <CadClientProvider value={client}>
        <CadOfficeProvider value={office}>
          <OpenModelHere projectId={PROJECT_ID}>{children}</OpenModelHere>
        </CadOfficeProvider>
      </CadClientProvider>
    </AppConfigProvider>
  )
  return { asked, show }
}

const pill = (globalIds: string[]) => (
  <>
    <PillShow globalIds={globalIds} />
    <PillNote globalIds={globalIds} />
  </>
)
const press = () => screen.findByRole('button', { name: 'Show in Archicad' })
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 120)))

beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))
afterEach(() => vi.restoreAllMocks())

describe('showing what the viewer shows in the open model', () => {
  it('shows several picked elements by their IFC ids, and the same place ends it', async () => {
    const { show } = draw(pill([WALL, DOOR]))
    fireEvent.click(await press())
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[0][1]).toMatchObject({ mode: 'highlight', window: '3d', groups: [{ ifcGlobalIds: [WALL, DOOR] }] })
    const end = await screen.findByRole('button', { name: 'Remove colours' })
    await waitFor(() => expect(useShownStore.getState().state).toBe('shown'))
    fireEvent.click(end)
    await waitFor(() => expect(show.mock.lastCall?.[1].mode).toBe('clear'))
  })

  it('names the model of this project where several are open', async () => {
    const other = model({ instanceId: 'other', projectKey: 'b'.repeat(64), linkedProjectId: 'project-1' })
    const { show } = draw(pill([WALL]), { connection: connection({ models: [other, model()] }) })
    fireEvent.click(await press())
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[0][1].projectKey).toBe('a'.repeat(64))
  })

  it('says that the open model does not have the element, and can be pressed again', async () => {
    draw(pill([WALL]), { connection: connection(), show: 'missing' })
    fireEvent.click(await press())
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''))
    expect(await press()).toBeInTheDocument()
  })

  it('says why it failed', async () => {
    draw(pill([WALL]), { connection: connection(), show: 'failed' })
    fireEvent.click(await press())
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''))
  })

  it('offers nothing while no model of this project is open', async () => {
    const { asked } = draw(pill([WALL]), { connection: connection({ models: [] }) })
    await waitFor(() => expect(asked).toHaveBeenCalled())
    await settle()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('does not even ask in an office without a CAD connection', async () => {
    const { asked } = draw(pill([WALL]), undefined, null)
    await settle()
    expect(asked).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('stands beside failed checks', async () => {
    const { show } = draw(<ShowLink globalIds={[DOOR]} />)
    fireEvent.click(await press())
    await waitFor(() => expect(show.mock.calls[0]?.[1].groups[0].ifcGlobalIds).toEqual([DOOR]))
  })

  it('stands in the menu after what it says of the element, and only over an element', async () => {
    const entries: ActionMenuEntry[] = [
      { type: 'item', id: 'properties', label: 'Properties', onSelect: () => undefined },
      { type: 'separator' },
      { type: 'item', id: 'fit', label: 'Fit', onSelect: () => undefined },
    ]
    const ids = (list: ActionMenuEntry[]) => list.map((entry) => ('id' in entry ? entry.id : '-')).join(' ')
    const Menu = () => {
      const withShow = useMenuWithShow()
      return (
        <p>
          {ids(withShow(entries, { globalId: WALL } as BimViewerElement))} | {ids(withShow(entries, null))}
        </p>
      )
    }
    draw(<Menu />)
    expect(await screen.findByText('properties show-in-program - fit | properties - fit')).toBeInTheDocument()
  })
})

describe('a colleague’s mark in the CAD program', () => {
  const mark = { id: 'mark-1', viewpoint: { id: 'vp-1', versionId: null, selectionCount: 1, hasSection: false, hasSnapshot: false } } as AnnotationView
  const viewpoint = {
    id: 'vp-1',
    annotationId: 'mark-1',
    versionId: null,
    origin: 'captured',
    camera: null,
    clippingPlanes: [],
    components: { selection: [WALL], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: { point: { x: 0, y: 0, z: 0 }, globalId: DOOR },
    hasSnapshot: false,
    createdAt: '2026-12-01T08:00:00.000Z',
  }

  it('shows the elements it was set on and the one its pin stands on', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ viewpoint }))
    const { show } = draw(<ShowMark documentId="doc-1" mark={mark} />)
    fireEvent.click(await press())
    await waitFor(() => expect(show.mock.calls[0]?.[1].groups[0].ifcGlobalIds).toEqual([WALL, DOOR]))
  })

  it('says so when it cannot be read', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 500 }))
    const { show } = draw(<ShowMark documentId="doc-1" mark={mark} />)
    fireEvent.click(await press())
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''))
    expect(show).not.toHaveBeenCalled()
  })

  it('offers nothing for a mark on no element', async () => {
    const { asked } = draw(<ShowMark documentId="doc-1" mark={{ ...mark, viewpoint: { ...mark.viewpoint!, selectionCount: 0 } }} />)
    await waitFor(() => expect(asked).toHaveBeenCalled())
    await settle()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
