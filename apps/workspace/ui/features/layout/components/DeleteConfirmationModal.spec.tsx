import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect } from 'vitest'
import { research as german } from '@/i18n/dictionaries/de/research'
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
    expect(screen.getByRole('dialog')).toHaveTextContent('“Dachausbau” and the files attached to it are deleted. This cannot be undone.')
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Are you sure')

    rerender(asked('  '))
    expect(screen.getByRole('dialog')).toHaveTextContent('This chat and the files attached to it are deleted.')
    expect(screen.getByRole('button', { name: 'Delete chat' })).toBeInTheDocument()
  })
})

describe('the question before a chat is deleted', () => {
  test('quotes the name the German way', () => {
    expect(german.deleteModals.session.named).toContain('„{name}“')
  })
})
