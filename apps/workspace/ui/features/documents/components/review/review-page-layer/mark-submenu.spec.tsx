import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { I18nProvider } from '@/i18n'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { mark } from '../../document-view/document-view-marks.fixtures'
import { MarkSubmenu } from './mark-submenu'

const guests = [
  { personId: 'guest_jakob', name: 'Jakob Huber', label: 'Structural', external: true },
  { personId: 'guest_lena', name: 'Lena Gruber', label: 'MEP', external: true },
]

async function guestMenu(update: DocumentReview['update']) {
  const review = { round: { review: { people: guests } }, documentId: 'doc-1', update } as unknown as DocumentReview
  const { unmount } = render(
    <I18nProvider initialLocale="en" fixedLocale>
      <DropdownMenu open>
        <DropdownMenuTrigger asChild>
          <span />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <MarkSubmenu entry="visibleTo" review={review} annotation={mark({ sharedWith: ['guest_jakob', 'guest_lena'] })} />
        </DropdownMenuContent>
      </DropdownMenu>
    </I18nProvider>
  )
  const trigger = screen.getByRole('menuitem', { name: 'Visible to' })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: 'ArrowRight' })
  return { choice: await screen.findByRole('menu', { name: 'Visible to' }), unmount }
}

function pending() {
  let land: () => void = () => undefined
  const update = vi.fn(() => new Promise<never>((resolve) => (land = () => resolve(undefined as never))))
  return { update: update as unknown as DocumentReview['update'], calls: update, land: () => land() }
}

describe('who a mark is visible to, from its right-click', () => {
  it('holds the other guests while one change is saved, so a second never starts from the list before it', async () => {
    const { update, calls, land } = pending()
    const { choice } = await guestMenu(update)
    fireEvent.click(within(choice).getByRole('menuitemcheckbox', { name: /Jakob Huber/ }))
    expect(calls).toHaveBeenCalledWith('ann-1', { sharedWith: ['guest_lena'] })
    expect(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ }))
    expect(calls).toHaveBeenCalledTimes(1)
    await act(async () => land())
    expect(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ })).not.toHaveAttribute('aria-disabled')
  })

  it('still holds them when the menu is closed and opened again before the change lands', async () => {
    const { update, calls, land } = pending()
    const first = await guestMenu(update)
    fireEvent.click(within(first.choice).getByRole('menuitemcheckbox', { name: /Jakob Huber/ }))
    first.unmount()
    const { choice } = await guestMenu(update)
    fireEvent.click(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ }))
    expect(calls).toHaveBeenCalledTimes(1)
    await act(async () => land())
    expect(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ })).not.toHaveAttribute('aria-disabled')
  })
})
