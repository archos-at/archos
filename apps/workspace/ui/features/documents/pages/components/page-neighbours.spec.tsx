import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { server } from '@/mocks/server'
import { I18nProvider } from '@/i18n'
import { createdPage, pageRoute } from '../../hooks/new-page.fixtures'
import { PagesBeside, PagesInside } from './page-neighbours'

const ref = (id: string, title: string) => ({ id, title, href: `/app/projects/proj-1/files?doc=${id}`, icon: null })
const HANDBOOK = ref('handbook', 'Projekthandbuch')
const DETAILS = ref('details', 'Details')
const COLOURS = ref('colours', 'Farbkonzept')
const openDocument = vi.fn()

const inGerman = (ui: React.ReactNode) => render(<I18nProvider initialLocale="de">{ui}</I18nProvider>)

describe('the pages around a page', () => {
  beforeEach(() => openDocument.mockClear())

  it('leads to the page it was made in, and to those beside it', async () => {
    const page = createdPage({ id: 'details', parent: HANDBOOK, siblings: [DETAILS, COLOURS] })
    inGerman(<PagesBeside page={page} parent={HANDBOOK} openDocument={openDocument} />)
    await userEvent.click(screen.getByRole('link', { name: 'Angelegt in Projekthandbuch' }))
    await userEvent.click(screen.getByRole('button', { name: 'Seiten in „Projekthandbuch“' }))
    expect(screen.getByRole('menuitemradio', { name: 'Details' })).toBeChecked()
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Farbkonzept' }))
    expect(openDocument.mock.calls).toEqual([[HANDBOOK.href], [COLOURS.href]])
  })

  it('offers no list to a page that stands alone in its parent', () => {
    inGerman(<PagesBeside page={createdPage({ id: 'details', parent: HANDBOOK, siblings: [DETAILS] })} parent={HANDBOOK} openDocument={openDocument} />)
    expect(screen.queryByTestId('page-siblings')).not.toBeInTheDocument()
  })

  it('lists the pages in it that the text does not show', () => {
    inGerman(<PagesInside page={createdPage({ children: [DETAILS, COLOURS], links: [DETAILS] })} mayAdd={false} openDocument={openDocument} />)
    const inside = within(screen.getByRole('region', { name: 'Seiten in dieser Seite' }))
    expect(inside.getAllByRole('link').map((link) => link.textContent)).toEqual(['Farbkonzept'])
    expect(inside.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows a reader nothing when there is nothing inside', () => {
    inGerman(<PagesInside page={createdPage()} mayAdd={false} openDocument={openDocument} />)
    expect(screen.queryByTestId('page-children')).not.toBeInTheDocument()
  })

  it('makes the next page in it, in the same folder, and opens it', async () => {
    const route = pageRoute()
    server.use(route.handler)
    inGerman(<PagesInside page={createdPage({ id: 'handbook', folderId: 'f-1' })} mayAdd openDocument={openDocument} />)
    await userEvent.click(screen.getByRole('button', { name: 'Neue Seite in dieser' }))
    await waitFor(() => expect(openDocument).toHaveBeenCalledWith(expect.stringContaining('page-1')))
    expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Unbenannte Seite', folderId: 'f-1', parentId: 'handbook' }])
  })
})
