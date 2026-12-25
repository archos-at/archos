import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { RenameDocumentDialog } from './rename-document-dialog'
import type { ActionableDocument } from './use-document-actions'

const COPY: ActionableDocument = { id: 'doc-1', filename: 'Haus v2.9 2.ifc', modelCopy: { name: 'Haus v2.9' } }

function open(document: ActionableDocument) {
  const onRename = vi.fn(async (_name: string | null) => 'renamed' as const)
  const onOpenChange = vi.fn()
  render(<RenameDocumentDialog open onOpenChange={onOpenChange} document={document} scope="files" onRename={onRename} />)
  const name = screen.getByRole('textbox')
  return { onRename, onOpenChange, name, save: () => fireEvent.click(screen.getByTestId('rename-submit')) }
}

it('starts with the name of the copied model, whose last dot is no file ending, and keeps the one of the file', async () => {
  const { name, onRename, save } = open(COPY)
  expect(name).toHaveValue('Haus v2.9')
  expect(screen.getByTestId('rename-extension')).toHaveTextContent('.ifc')
  expect(screen.queryByRole('button', { name: /original/i })).not.toBeInTheDocument()

  fireEvent.change(name, { target: { value: 'Einreichung' } })
  save()
  await waitFor(() => expect(onRename).toHaveBeenCalledWith('Einreichung.ifc'))
})

it('leaves the copied model its name when nothing was changed', () => {
  const { onRename, onOpenChange, save } = open(COPY)
  save()
  expect(onOpenChange).toHaveBeenCalledWith(false)
  expect(onRename).not.toHaveBeenCalled()
})

it('offers a renamed file its own name back', () => {
  open({ id: 'doc-2', filename: 'plan.pdf', displayName: 'Einreichplan.pdf' })
  expect(screen.getByRole('textbox')).toHaveValue('Einreichplan')
  expect(screen.getByRole('button', { name: /original/i })).toBeInTheDocument()
})
