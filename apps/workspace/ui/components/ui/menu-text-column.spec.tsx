import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { Trash2 } from 'lucide-react'
import { render, screen } from '@/test-utils'
import { InboxLaterMenu } from '@/features/collaboration/components/InboxLaterMenu'
import { ActionMenu, type ActionMenuEntry } from './action-menu'
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from './menu'

const INSET = 'data-inset'

async function open(entries: ActionMenuEntry[]): Promise<void> {
  render(<ActionMenu mode="dropdown" entries={entries} trigger={<button type="button">More</button>} />)
  await userEvent.click(screen.getByRole('button', { name: 'More' }))
}

describe('a menu’s text stands in one column', () => {
  it('indents a plain entry beside chosen ones, as beside an icon', async () => {
    await open([
      { type: 'radio-group', value: 'lead', onValueChange: vi.fn(), items: [{ value: 'lead', label: 'Lead' }] },
      { type: 'item', id: 'revoke', label: 'Revoke access' },
    ])
    expect(screen.getByRole('menuitem', { name: 'Revoke access' })).toHaveAttribute(INSET, 'true')
  })

  it('leaves a menu of plain entries flush', async () => {
    await open([{ type: 'item', id: 'rename', label: 'Rename' }])
    expect(screen.getByRole('menuitem', { name: 'Rename' })).not.toHaveAttribute(INSET)
  })

  it('leaves an entry with its own icon where the icon puts it', async () => {
    await open([{ type: 'item', id: 'bin', label: 'Bin', icon: Trash2 }])
    expect(screen.getByRole('menuitem', { name: 'Bin' })).not.toHaveAttribute(INSET)
  })

  it('puts a radio item’s text and mark where the other items have theirs', async () => {
    render(
      <Menu defaultOpen>
        <MenuTrigger>View</MenuTrigger>
        <MenuContent>
          <MenuRadioGroup value="cards">
            <MenuRadioItem value="cards">Cards</MenuRadioItem>
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
    )
    const item = await screen.findByRole('menuitemradio', { name: 'Cards' })
    expect(item).toHaveClass('pl-8.5')
    expect(item.querySelector('span')).toHaveClass('left-2.5')
  })

  it('offers the times to put a matter off to without one icon among them', async () => {
    render(
      <InboxLaterMenu open onOpenChange={() => {}} onLater={() => {}}>
        <button type="button">Later</button>
      </InboxLaterMenu>
    )
    const items = await screen.findAllByRole('menuitem')
    expect(items.length).toBeGreaterThan(1)
    expect(items.filter((item) => item.querySelector('svg'))).toEqual([])
  })
})
