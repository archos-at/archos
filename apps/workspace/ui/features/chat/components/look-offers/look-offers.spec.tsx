import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { OfficeLookProvider } from '@/features/design-systems/office-look'
import { useChatStore } from '../../store'
import { LookOfferOnArrival } from './look-offer-on-arrival'
import { LookOfferUnderFile } from './look-offer-under-file'

const PATH = '/drafts/report.docx'
const RIGHTS = { canManage: true, designsInChat: true, holder: 'office:person' }

const serve = (scope: string) => {
  const fetchMock = vi.fn(async () => Response.json({ designSystem: { id: 'x', scope } }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const renderOffers = (rights = RIGHTS) =>
  render(
    <I18nProvider initialLocale="en">
      <OfficeLookProvider officeName="Atelier Nord" rights={rights}>
        <LookOfferOnArrival />
        <LookOfferUnderFile messageId="m1" path={PATH} />
      </OfficeLookProvider>
    </I18nProvider>
  )

beforeEach(() => {
  window.localStorage.clear()
  useChatStore.setState({
    composerPrefill: null,
    filesToAttach: [],
    composerTemporary: false,
    isStreaming: false,
    currentConversation: { id: 'c', messages: [{ id: 'm1', cards: [{ type: 'document_draft', title: 'Report', path: PATH }] }] } as never,
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the offer of a look of its own', () => {
  it('stands beside a file in the standard look, and asks for the look on one press', async () => {
    serve('platform')
    renderOffers()
    expect(await screen.findByText('This file has the standard look.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Give it our own look' }))
    expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Give our office its own look.', send: true })
    expect(screen.queryByTestId('look-offer-file')).toBeNull()
  })

  it('takes the letterhead on an empty chat', async () => {
    serve('platform')
    renderOffers()
    expect(await screen.findByText('Files that look like Atelier Nord')).toBeTruthy()
    const letter = new File(['x'], 'Letter.docx')
    await userEvent.upload(screen.getByTestId('look-file-input'), letter)
    await waitFor(() => expect(useChatStore.getState().filesToAttach).toEqual([letter]))
    expect(useChatStore.getState().composerPrefill).toMatchObject({ send: true, aboutFiles: true })
  })

  it('starts without a file on an empty chat too', async () => {
    serve('platform')
    renderOffers()
    await userEvent.click(await screen.findByRole('button', { name: 'Start without a file' }))
    expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Give our office its own look.', send: true })
  })

  it('goes only where it was dismissed, and stays away there', async () => {
    serve('platform')
    const { unmount } = renderOffers()
    const arrival = await screen.findByTestId('look-offer-arrival')
    await screen.findByTestId('look-offer-file')
    await userEvent.click(within(arrival).getByRole('button', { name: 'Do not offer this again' }))
    expect(screen.queryByTestId('look-offer-arrival')).toBeNull()
    expect(screen.getByTestId('look-offer-file')).toBeTruthy()
    unmount()
    renderOffers()
    expect(await screen.findByTestId('look-offer-file')).toBeTruthy()
    expect(screen.queryByTestId('look-offer-arrival')).toBeNull()
  })

  it.each([
    ['the office has its own look', 'organization', RIGHTS],
    ['the person may not change it', 'platform', { ...RIGHTS, canManage: false }],
  ])('is not made where %s', async (_, scope, rights) => {
    const fetchMock = serve(scope)
    renderOffers(rights)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(rights.canManage ? 2 : 0))
    expect(screen.queryByTestId('look-offer-file')).toBeNull()
    expect(screen.queryByTestId('look-offer-arrival')).toBeNull()
  })

  it('is not made in a temporary chat', async () => {
    serve('platform')
    useChatStore.setState((state) => ({
      composerTemporary: true,
      currentConversation: { ...state.currentConversation, temporary: true } as never,
    }))
    renderOffers()
    await act(async () => undefined)
    expect(screen.queryByTestId('look-offer-file')).toBeNull()
    expect(screen.queryByTestId('look-offer-arrival')).toBeNull()
  })

  it('hides without giving up its room once the chat turns temporary, and comes back with it', async () => {
    serve('platform')
    renderOffers()
    const offer = await screen.findByTestId('look-offer-arrival')
    act(() => useChatStore.setState({ composerTemporary: true }))
    expect(screen.getByTestId('look-offer-arrival')).toBe(offer)
    expect(offer).toHaveAttribute('inert')
    expect(offer).toHaveAttribute('aria-hidden', 'true')
    act(() => useChatStore.setState({ composerTemporary: false }))
    expect(offer).not.toHaveAttribute('inert')
  })

  it('leads to the settings where the agent cannot design', async () => {
    serve('platform')
    renderOffers({ ...RIGHTS, designsInChat: false })
    expect((await screen.findByRole('link', { name: 'Give it our own look' })).getAttribute('href')).toBe('/app/organization/design')
    expect(screen.getByRole('link', { name: 'Set logo and colours' })).toBeTruthy()
  })
})
