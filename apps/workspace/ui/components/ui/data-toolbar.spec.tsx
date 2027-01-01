import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { DataToolbar } from './data-toolbar'

const base = {
  searchValue: '',
  onSearchChange: vi.fn(),
  searchPlaceholder: 'Filter documents…',
  searchLabel: 'Filter documents',
  clearLabel: 'Clear filter',
}

describe('DataToolbar', () => {
  test('searches in a field as high as the small controls beside it', () => {
    render(<DataToolbar {...base} />)
    expect(screen.getByRole('textbox', { name: 'Filter documents' })).toHaveClass('h-8')
  })

  test('offers a clear affordance only once there is something to clear', async () => {
    const onSearchChange = vi.fn()
    const { rerender } = render(<DataToolbar {...base} onSearchChange={onSearchChange} />)
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull()

    rerender(<DataToolbar {...base} searchValue="oib" onSearchChange={onSearchChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
    expect(onSearchChange).toHaveBeenCalledWith('')
  })

  test('drops the selection on Escape, and has nothing to drop without one', async () => {
    const onClearSelection = vi.fn()
    const selecting = { ...base, selectionLabel: (count: number) => `${count} selected`, onClearSelection }
    const { rerender } = render(<DataToolbar {...selecting} selectedCount={0} />)
    await userEvent.keyboard('{Escape}')
    expect(onClearSelection).not.toHaveBeenCalled()
    rerender(<DataToolbar {...selecting} selectedCount={2} />)
    await userEvent.keyboard('{Escape}')
    expect(onClearSelection).toHaveBeenCalledTimes(1)
  })

  test('counts the selection in place: a ticked row moves no words', () => {
    const selecting = { ...base, selectionLabel: (count: number) => `${count} selected`, onClearSelection: vi.fn() }
    const { rerender, container } = render(<DataToolbar {...selecting} selectedCount={2} />)
    rerender(<DataToolbar {...selecting} selectedCount={3} />)
    expect(screen.getByText('3 selected')).toHaveClass('tabular-nums')
    expect(container.querySelector('.animate-text-lands')).toBeNull()
  })

  test('swaps to the selection bar once rows are selected', () => {
    render(
      <DataToolbar
        {...base}
        selectedCount={3}
        selectionLabel={(count) => `${count} selected`}
        selectionActions={<button type="button">Reclassify</button>}
        onClearSelection={vi.fn()}
        clearSelectionLabel="Clear"
      />,
    )

    expect(screen.getByTestId('data-toolbar-selection')).toBeDefined()
    expect(screen.queryByTestId('data-toolbar')).toBeNull()
    expect(screen.getByText('3 selected')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Reclassify' })).toBeDefined()
    expect(screen.queryByLabelText('Filter documents')).toBeNull()
  })
})
