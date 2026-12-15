import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { I18nProvider } from '@/i18n'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { mark } from '../../document-view/document-view-marks.fixtures'
import type { SheetMenuHost } from './sheet-menu'
import { SheetMenuLines } from './sheet-menu-lines'

const guests = [
  { personId: 'guest_jakob', name: 'Jakob Huber', label: 'Structural', external: true },
  { personId: 'guest_lena', name: 'Lena Gruber', label: 'MEP', external: true },
]

function guestMenu(update: DocumentReview['update']) {
  const review = { round: { review: { people: guests } }, tape: {}, me: 'user_anna', canAnnotate: true, documentId: 'doc-1', update } as unknown as DocumentReview
  const host = { items: {}, agent: {}, copyLink: vi.fn() } as unknown as SheetMenuHost
  render(
    <I18nProvider initialLocale="en" fixedLocale>
      <DropdownMenu open>
        <DropdownMenuTrigger asChild>
          <span />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <SheetMenuLines
            lines={[{ entry: 'visibleTo' }]}
            spot={{ page: 1, x: 0.5, y: 0.5, annotationId: 'ann-1' }}
            review={review}
            host={host}
            size={{ width: 100, height: 100 }}
            annotation={mark({ sharedWith: ['guest_jakob', 'guest_lena'] })}
            room={null}
            countAlike={null}
            measured={null}
            onOpen={vi.fn()}
            onMeasureFrom={vi.fn()}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </I18nProvider>
  )
  const trigger = screen.getByRole('menuitem', { name: 'Visible to' })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: 'ArrowRight' })
  return screen.findByRole('menu', { name: 'Visible to' })
}

describe('who a mark is visible to, from its right-click', () => {
  it('holds the other guests while one change is saved, so a second never starts from the list before it', async () => {
    let land: () => void = () => undefined
    const update = vi.fn(() => new Promise<never>((resolve) => (land = () => resolve(undefined as never))))
    const choice = await guestMenu(update as unknown as DocumentReview['update'])
    fireEvent.click(within(choice).getByRole('menuitemcheckbox', { name: /Jakob Huber/ }))
    expect(update).toHaveBeenCalledWith('ann-1', { sharedWith: ['guest_lena'] })
    expect(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ }))
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => land())
    expect(within(choice).getByRole('menuitemcheckbox', { name: /Lena Gruber/ })).not.toHaveAttribute('aria-disabled')
  })
})
