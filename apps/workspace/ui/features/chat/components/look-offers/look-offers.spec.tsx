import { act, render, screen, waitFor } from '@testing-library/react'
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
    <I18nProvider initialLocale="en" fixedLocale>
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
    await userEvent.click(screen.getByRole('button', { name: 'Make it ours' }))
    expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Give our office its own look.', send: true })
    expect(screen.queryByTestId('look-offer-file')).toBeNull()
  })

  it('takes the letterhead on an empty chat', async () => {
    serve('platform')
    renderOffers()
    expect(await screen.findByText('Files that look like Atelier Nord')).toBeTruthy()
    const letter = new File(['x'], 'Letter.docx')
    await userEvent.upload(screen.getByTestId('look-file-input'), letter)
    expect(useChatStore.getState().filesToAttach).toEqual([letter])
    expect(useChatStore.getState().composerPrefill).toMatchObject({ send: true, aboutFiles: true })
  })

  it('goes everywhere at one dismissal and stays away', async () => {
    serve('platform')
    const { unmount } = renderOffers()
    await screen.findByTestId('look-offer-file')
    await userEvent.click(screen.getAllByRole('button', { name: 'Do not offer this again' })[0])
    expect(screen.queryByTestId('look-offer-file')).toBeNull()
    expect(screen.queryByTestId('look-offer-arrival')).toBeNull()
    unmount()
    const again = serve('platform')
    renderOffers()
    await act(async () => undefined)
    expect(again).not.toHaveBeenCalled()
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

  it('leads to the settings where the agent cannot design', async () => {
    serve('platform')
    renderOffers({ ...RIGHTS, designsInChat: false })
    expect((await screen.findByRole('link', { name: 'Make it ours' })).getAttribute('href')).toBe('/app/organization/design')
    expect(screen.getByRole('link', { name: 'Set logo and colours' })).toBeTruthy()
  })
})
