import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PageView } from '@/lib/pages/page-wire'
import { createdPage } from '../../hooks/new-page.fixtures'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { json } from './document-view-marks.fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const ID = '00000000-0000-4000-8000-000000000010'
const HANDBOOK = { id: '00000000-0000-4000-8000-000000000020', title: 'Handbook', href: '/app/projects/proj-1/files?doc=20', icon: null }
const own = { id: ID, title: 'Notes', href: `/app/projects/proj-1/files?doc=${ID}`, icon: null }
const other = { ...own, id: '00000000-0000-4000-8000-000000000030', title: 'Colours' }
const page: PageView = createdPage({ id: ID, title: 'Notes', filename: 'Notes.md', markdown: 'Text.\n', parent: HANDBOOK, siblings: [own, other] })

async function openPage(): Promise<{ title: HTMLElement; named: string[] }> {
  const named: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/page')) return json({ page })
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true })
    if (init?.method === 'PATCH') {
      const { displayName } = JSON.parse(String(init.body)) as { displayName: string }
      named.push(displayName)
      return json({ id: ID, filename: 'Notes.md', displayName })
    }
    return json({}, 404)
  })
  const file = { ...mockFile, id: ID, filename: 'Notes.md', displayName: null, contentType: 'text/markdown', authoredBy: 'user' as const }
  render(<DocumentView placement="page" file={file} projectId="proj-1" />)
  return { title: await screen.findByTestId('page-title'), named }
}
const header = (): HTMLElement => screen.getByTestId('document-view-name')

afterEach(() => vi.restoreAllMocks())

describe('the name of an open page', () => {
  it('stands in the header and in the list of its neighbours with every letter, before it is saved', async () => {
    const { title, named } = await openPage()
    expect(header()).toHaveTextContent('Notes')
    fireEvent.change(title, { target: { value: 'Notes on the roof' } })
    expect(header()).toHaveTextContent('Notes on the roof')
    expect(named).toEqual([])
    await userEvent.click(screen.getByTestId('page-siblings'))
    expect(await screen.findByRole('menuitemradio', { name: 'Notes on the roof' })).toBeChecked()
    expect(screen.getByRole('menuitemradio', { name: 'Colours' })).toBeInTheDocument()
  })

  it('falls back to the saved one while the field is empty', async () => {
    const { title } = await openPage()
    fireEvent.change(title, { target: { value: '' } })
    expect(header()).toHaveTextContent('Notes')
  })

  it('comes into the page when it is given in the menu', async () => {
    const { title, named } = await openPage()
    await userEvent.click(screen.getByTestId('document-actions-trigger'))
    await userEvent.click(await screen.findByTestId('document-action-rename'))
    const field = within(await screen.findByRole('dialog')).getByRole('textbox')
    await userEvent.clear(field)
    await userEvent.type(field, 'Roof')
    await userEvent.click(screen.getByTestId('rename-submit'))
    await waitFor(() => expect(title).toHaveValue('Roof'))
    expect(header()).toHaveTextContent('Roof')
    expect(new Set(named)).toEqual(new Set(['Roof.md']))
  })
})
