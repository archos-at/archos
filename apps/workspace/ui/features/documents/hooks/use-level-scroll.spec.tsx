import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { childTowards, useLevelScroll } from './use-level-scroll'

const FOLDERS = [
  { id: 'plans', parentId: null },
  { id: 'ground', parentId: 'plans' },
  { id: 'west', parentId: 'ground' },
  { id: 'mail', parentId: null },
]

function Level({ folderId, loading = false, waitForLoad = false }: { folderId: string | null; loading?: boolean; waitForLoad?: boolean }) {
  const ref = useLevelScroll<HTMLDivElement>({ folderId, folders: FOLDERS, loading, waitForLoad })
  const children = FOLDERS.filter((folder) => folder.parentId === folderId)
  return (
    <div ref={ref} data-testid="scroller">
      {!loading &&
        children.map((folder) => (
          <button key={folder.id} type="button" tabIndex={-1} data-roving-item={`folder:${folder.id}`}>
            {folder.id}
          </button>
        ))}
    </div>
  )
}

function trackScroll(element: HTMLElement): void {
  let top = 0
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value
    },
  })
}

function scrollTo(element: HTMLElement, top: number): void {
  element.scrollTop = top
  fireEvent.scroll(element)
}

describe('useLevelScroll', () => {
  it('starts a folder one opens at the top', () => {
    const { rerender } = render(<Level folderId={null} />)
    const scroller = screen.getByTestId('scroller')
    trackScroll(scroller)
    scrollTo(scroller, 640)

    rerender(<Level folderId="plans" />)
    expect(scroller.scrollTop).toBe(0)
  })

  it('focuses the first item of a folder opened from the keyboard, so the arrow keys go on working', () => {
    const { rerender } = render(<Level folderId={null} />)
    screen.getByText('plans').focus()
    rerender(<Level folderId="plans" />)
    expect(document.activeElement).toBe(screen.getByText('ground'))
  })

  it('leaves the focus where it is when it was outside the pane, as in a field', () => {
    const field = document.createElement('input')
    document.body.appendChild(field)
    const { rerender } = render(<Level folderId={null} />)
    field.focus()
    rerender(<Level folderId="plans" />)
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  it('brings back the place one left when going back up, and focuses the folder one came from', () => {
    const { rerender } = render(<Level folderId={null} />)
    const scroller = screen.getByTestId('scroller')
    trackScroll(scroller)
    scrollTo(scroller, 640)
    rerender(<Level folderId="plans" />)
    scrollTo(scroller, 120)

    rerender(<Level folderId={null} />)
    expect(scroller.scrollTop).toBe(640)
    expect(screen.getByRole('button', { name: 'plans' })).toHaveFocus()
  })

  it('waits for the level’s first page before restoring, so a clamped offset never sticks', () => {
    const { rerender } = render(<Level folderId={null} waitForLoad />)
    const scroller = screen.getByTestId('scroller')
    trackScroll(scroller)
    scrollTo(scroller, 900)
    rerender(<Level folderId="plans" waitForLoad />)

    rerender(<Level folderId={null} waitForLoad />)
    scrollTo(scroller, 30)
    rerender(<Level folderId={null} waitForLoad loading />)
    expect(scroller.scrollTop).toBe(30)

    rerender(<Level folderId={null} waitForLoad />)
    expect(scroller.scrollTop).toBe(900)
    expect(screen.getByRole('button', { name: 'plans' })).toHaveFocus()
  })

  it('jumping up two levels focuses the folder on the way down', () => {
    const { rerender } = render(<Level folderId="west" />)
    const scroller = screen.getByTestId('scroller')
    trackScroll(scroller)

    rerender(<Level folderId="plans" />)
    expect(screen.getByRole('button', { name: 'ground' })).toHaveFocus()
  })

  it('finds the child on the way from a folder to an ancestor, and none to a sibling', () => {
    expect(childTowards(FOLDERS, null, 'west')).toBe('plans')
    expect(childTowards(FOLDERS, 'plans', 'west')).toBe('ground')
    expect(childTowards(FOLDERS, 'mail', 'west')).toBeNull()
    expect(childTowards(FOLDERS, null, null)).toBeNull()
  })
})
