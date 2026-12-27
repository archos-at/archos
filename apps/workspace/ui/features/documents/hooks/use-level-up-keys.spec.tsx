import { describe, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { isLevelUpKey, useLevelUpKeys } from './use-level-up-keys'

const FOLDERS = [
  { id: 'plans', parentId: null, name: 'Pläne', path: '/Pläne' },
  { id: 'ground', parentId: 'plans', name: 'EG', path: '/Pläne/EG' },
]

function Pane({ onNavigate, enabled = true }: { onNavigate: (id: string | null) => void; enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLevelUpKeys(ref, { folders: FOLDERS, currentFolderId: 'ground', onNavigate }, enabled)
  return (
    <>
      <div ref={ref}>
        <button type="button">Plan</button>
        <input aria-label="Name" />
      </div>
      <button type="button">Elsewhere</button>
    </>
  )
}

describe('useLevelUpKeys', () => {
  it('opens the parent with Backspace on something in the pane', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(<Pane onNavigate={onNavigate} />)

    screen.getByRole('button', { name: 'Plan' }).focus()
    await user.keyboard('{Backspace}')
    expect(onNavigate).toHaveBeenCalledWith('plans')
  })

  it('leaves Backspace to a field inside the pane', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(<Pane onNavigate={onNavigate} />)

    await user.click(screen.getByRole('textbox', { name: 'Name' }))
    await user.keyboard('ab{Backspace}')
    expect(onNavigate).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('a')
  })

  it('leaves the keys to the rest of the page, and is off while a search runs', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    const { unmount } = render(<Pane onNavigate={onNavigate} />)

    screen.getByRole('button', { name: 'Elsewhere' }).focus()
    await user.keyboard('{Backspace}')
    unmount()
    render(<Pane onNavigate={onNavigate} enabled={false} />)
    screen.getByRole('button', { name: 'Plan' }).focus()
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}')
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('reads Backspace, Alt+ArrowUp and Cmd+ArrowUp as up, and nothing else', () => {
    const key = (key: string, mods: Partial<Record<'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey', boolean>> = {}) =>
      isLevelUpKey({ key, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false, ...mods })
    expect(key('Backspace')).toBe(true)
    expect(key('ArrowUp', { altKey: true })).toBe(true)
    expect(key('ArrowUp', { metaKey: true })).toBe(true)
    expect(key('ArrowUp')).toBe(false)
    expect(key('Backspace', { metaKey: true })).toBe(false)
    expect(key('ArrowUp', { altKey: true, shiftKey: true })).toBe(false)
  })

  it('leaves Backspace alone while files are selected, since a Mac’s delete key sends it; Alt+ArrowUp still goes up', () => {
    const none = { altKey: false, metaKey: false, ctrlKey: false, shiftKey: false }
    expect(isLevelUpKey({ ...none, key: 'Backspace' }, true)).toBe(false)
    expect(isLevelUpKey({ ...none, key: 'ArrowUp', altKey: true }, true)).toBe(true)
  })
})
