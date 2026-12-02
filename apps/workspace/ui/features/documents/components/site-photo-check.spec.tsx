import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import type { SitePhotoCheck, SitePhotoMark } from '@/lib/annotations/site-photo-wire'
import { SitePhotoCheckSection } from './site-photo-check'

const client = vi.hoisted(() => ({ read: vi.fn(), check: vi.fn(), update: vi.fn() }))

vi.mock('@/lib/annotations/client', () => ({
  readSitePhotoCheck: client.read,
  checkSitePhoto: client.check,
  updateAnnotation: client.update,
}))

const mark = (over: Partial<SitePhotoMark>): SitePhotoMark => ({
  annotationId: 'm1',
  documentId: 'plan',
  documentName: 'Grundriss EG.pdf',
  number: 4,
  kind: 'defect',
  body: 'Brandschutztür fehlt',
  page: 1,
  verdict: 'fixed',
  open: true,
  proposal: 'resolve',
  canEdit: true,
  ...over,
})

const result = (over: Partial<SitePhotoCheck>): SitePhotoCheck => ({
  photoId: 'photo',
  outcome: 'checked',
  marks: [],
  asked: 12,
  more: false,
  leftOut: 0,
  checkedAt: '2026-12-02T10:00:00.000Z',
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  client.read.mockResolvedValue(result({ outcome: 'never', checkedAt: null }))
  client.update.mockResolvedValue({})
})

const renderSection = (canCheck = true) =>
  render(<SitePhotoCheckSection photoId="photo" projectId="p1" canCheck={canCheck} />)

describe('SitePhotoCheckSection', () => {
  it('says in plain words what each mark the photo shows looks like', async () => {
    client.check.mockResolvedValue(
      result({
        marks: [
          mark({}),
          mark({ annotationId: 'm2', number: 5, verdict: 'still', proposal: null, body: 'Geländer zu niedrig' }),
          mark({ annotationId: 'm3', number: 6, verdict: 'unclear', proposal: null, body: 'Fuge prüfen' }),
        ],
      }),
    )
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: 'Check photo' }))

    const rows = await screen.findAllByTestId('site-photo-mark')
    expect(rows.map((row) => within(row).getByTestId('site-photo-verdict').textContent)).toEqual([
      'Looks fixed',
      'Still there',
      'Check it',
    ])
    expect(screen.getByText('Grundriss EG.pdf, mark 4')).toBeInTheDocument()
    expect(screen.getByText('A suggestion. Nothing is closed until you mark it as fixed.')).toBeInTheDocument()
    expect(screen.queryByText(/0\.\d/)).not.toBeInTheDocument()
  })

  it('resolves a mark only when the person presses the button', async () => {
    client.check.mockResolvedValue(result({ marks: [mark({})] }))
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Check photo' }))
    const resolve = await screen.findByRole('button', { name: 'Mark as fixed' })
    expect(client.update).not.toHaveBeenCalled()

    fireEvent.click(resolve)

    await waitFor(() => expect(screen.getByTestId('site-photo-resolved')).toHaveTextContent('Marked as fixed'))
    expect(client.update).toHaveBeenCalledWith('plan', 'm1', { status: 'resolved', expectedStatus: 'open' })
  })

  it('offers no resolve where there is no proposal', async () => {
    client.check.mockResolvedValue(result({ marks: [mark({ verdict: 'still', proposal: null })] }))
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Check photo' }))

    await screen.findByTestId('site-photo-mark')
    expect(screen.queryByRole('button', { name: 'Mark as fixed' })).not.toBeInTheDocument()
  })

  it.each([
    [result({ marks: [] }), 'This photo does not show any open mark.'],
    [result({ marks: [], asked: 0 }), 'This project has no open marks.'],
    [result({ outcome: 'failed' }), 'The photo could not be checked right now. Please try again.'],
    [result({ outcome: 'unreadable' }), 'This photo could not be read.'],
  ])('says the outcome %#', async (answer, text) => {
    client.check.mockResolvedValue(answer)
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: 'Check photo' }))

    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('shows the last check when the photo opens', async () => {
    client.read.mockResolvedValue(result({ marks: [mark({ verdict: 'still', proposal: null })] }))
    renderSection(false)

    expect(await screen.findByText('Still there')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Check/ })).not.toBeInTheDocument()
  })

  it('shows nothing to a reader who cannot check a photo never checked', async () => {
    const { container } = renderSection(false)

    await waitFor(() => expect(client.read).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
