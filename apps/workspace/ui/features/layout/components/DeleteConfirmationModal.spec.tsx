import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect } from 'vitest'
import { DeleteConfirmationModal } from './DeleteConfirmationModal'

describe('DeleteConfirmationModal', () => {
  test('calls onConfirm and closes when delete is clicked', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <DeleteConfirmationModal what="file" open={true} onOpenChange={onOpenChange} onConfirm={onConfirm} />
    )

    await user.click(screen.getByRole('button', { name: /delete file/i }))

    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  test('names the chat it deletes, and says "this chat" where it has no name', () => {
    const asked = (name?: string) => (
      <DeleteConfirmationModal what="session" name={name} open onOpenChange={vi.fn()} onConfirm={vi.fn()} />
    )
    const { rerender } = render(asked(' Dachausbau '))
    expect(screen.getByText('“Dachausbau”')).toBeInTheDocument()

    rerender(asked('  '))
    expect(screen.getByRole('dialog')).toHaveTextContent('You are about to delete this chat. You will lose')
    expect(screen.getByRole('button', { name: 'Delete chat' })).toBeInTheDocument()
  })
})
