import { createPortal } from 'react-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import { useMayStartPageIn, useNewPageOffer } from '@/hooks/use-new-page-offer'
import { ProjectFileDrop, routesDropToFiles } from './project-file-drop'
import { takeDroppedFiles } from '../lib/dropped-file-handover'
import { pageRoute } from '../hooks/new-page.fixtures'

const nav = vi.hoisted(() => ({ pathname: '/app/projects/p1/settings', push: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const plan = new File(['%PDF'], 'Grundriss.pdf', { type: 'application/pdf' })

function fileTransfer(files: File[]) {
  return { types: ['Files'], files, items: [] }
}

describe('routesDropToFiles', () => {
  it('takes a drop on a project page with no drop target of its own', () => {
    expect(routesDropToFiles('/app/projects/p1/settings', 'p1')).toBe(true)
    expect(routesDropToFiles('/app/projects/p1/automation/tasks', 'p1')).toBe(true)
  })

  it('leaves the sections that answer a drop themselves', () => {
    for (const section of ['chat', 'files', 'intake', 'setup']) {
      expect(routesDropToFiles(`/app/projects/p1/${section}`, 'p1')).toBe(false)
    }
  })

  it('leaves a path outside this project', () => {
    expect(routesDropToFiles('/app/projects/p2/settings', 'p1')).toBe(false)
  })
})

describe('ProjectFileDrop', () => {
  beforeEach(() => {
    nav.push.mockClear()
    nav.pathname = '/app/projects/p1/settings'
    takeDroppedFiles('p1')
  })

  it('hands a file dropped on Einstellungen to Dateien and opens it', async () => {
    render(
      <ProjectFileDrop projectId="p1">
        <p>Einstellungen</p>
      </ProjectFileDrop>
    )

    fireEvent.drop(screen.getByText('Einstellungen'), { dataTransfer: fileTransfer([plan]) })

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/p1/files'))
    expect(takeDroppedFiles('p1')).toEqual([plan])
    expect(takeDroppedFiles('p1')).toEqual([])
  })

  it('keeps an earlier drop when a second one lands before Dateien has taken it', async () => {
    const second = new File(['%PDF'], 'Schnitt.pdf', { type: 'application/pdf' })
    render(
      <ProjectFileDrop projectId="p1">
        <p>Einstellungen</p>
      </ProjectFileDrop>
    )

    fireEvent.drop(screen.getByText('Einstellungen'), { dataTransfer: fileTransfer([plan]) })
    fireEvent.drop(screen.getByText('Einstellungen'), { dataTransfer: fileTransfer([second]) })

    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(2))
    expect(takeDroppedFiles('p1')).toEqual([plan, second])
  })

  it('says no to a reader who may only read at the root, and sends nothing to Dateien', async () => {
    render(
      <ProjectFileDrop projectId="p1" rootAccess="read">
        <p>Einstellungen</p>
      </ProjectFileDrop>
    )

    fireEvent.dragEnter(screen.getByText('Einstellungen'), { dataTransfer: fileTransfer([plan]) })
    expect(screen.getByTestId('project-drop-overlay')).toHaveTextContent('Read only: you can’t drop files here.')
    fireEvent.drop(screen.getByText('Einstellungen'), { dataTransfer: fileTransfer([plan]) })

    await Promise.resolve()
    expect(nav.push).not.toHaveBeenCalled()
    expect(takeDroppedFiles('p1')).toEqual([])
  })

  it('leaves a dialog opened from the page alone: React bubbles its drop through the portal', async () => {
    render(
      <ProjectFileDrop projectId="p1">
        <p>Einstellungen</p>
        {createPortal(<p>Dialog</p>, document.body)}
      </ProjectFileDrop>
    )

    fireEvent.dragEnter(screen.getByText('Dialog'), { dataTransfer: fileTransfer([plan]) })
    expect(screen.queryByTestId('project-drop-overlay')).toBeNull()
    fireEvent.drop(screen.getByText('Dialog'), { dataTransfer: fileTransfer([plan]) })

    await Promise.resolve()
    expect(nav.push).not.toHaveBeenCalled()
    expect(takeDroppedFiles('p1')).toEqual([])
  })

  it('leaves the chat its own drop', async () => {
    nav.pathname = '/app/projects/p1/chat'
    render(
      <ProjectFileDrop projectId="p1">
        <p>Chat</p>
      </ProjectFileDrop>
    )

    fireEvent.drop(screen.getByText('Chat'), { dataTransfer: fileTransfer([plan]) })

    await Promise.resolve()
    expect(nav.push).not.toHaveBeenCalled()
    expect(takeDroppedFiles('p1')).toEqual([])
  })
})

describe('a new page on any page of the project', () => {
  const offered = () => renderHook(() => useNewPageOffer()).result

  it('is made at the root of its Files, and opened there', async () => {
    nav.push.mockClear()
    const route = pageRoute()
    server.use(route.handler)
    render(<ProjectFileDrop projectId="p1">Einstellungen</ProjectFileDrop>)

    const offer = offered()
    await act(async () => void (await offer.current?.create()))

    expect(route.asked).toEqual([{ projectId: 'p1', title: 'Untitled page', folderId: null }])
    expect(nav.push).toHaveBeenCalledWith('/app/projects/p1/files?doc=page-1')
  })

  it('is not offered in a closed project, nor to a person who may only read at its root', () => {
    const { rerender } = render(<ProjectFileDrop projectId="p1" disabled>Einstellungen</ProjectFileDrop>)
    expect(offered().current).toBeNull()
    rerender(<ProjectFileDrop projectId="p1" rootAccess="read">Einstellungen</ProjectFileDrop>)
    expect(offered().current).toBeNull()
    expect(renderHook(() => useMayStartPageIn('p1')).result.current).toBe(false)
  })

  it('is offered for this project and for no other', () => {
    render(<ProjectFileDrop projectId="p1">Einstellungen</ProjectFileDrop>)
    const mayStart = (projectId: string | null) => renderHook(() => useMayStartPageIn(projectId)).result.current
    expect([mayStart('p1'), mayStart('p2'), mayStart(null)]).toEqual([true, false, false])
  })
})
