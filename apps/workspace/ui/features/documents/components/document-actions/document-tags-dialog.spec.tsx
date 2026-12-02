import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { DocumentTagsDialog } from './document-tags-dialog'

describe('DocumentTagsDialog', () => {
  it('names the file and shows its tags to edit', () => {
    render(
      <DocumentTagsDialog open onOpenChange={vi.fn()} documentId="doc-1" name="Einreichplan_EG.pdf" tags={['Statik']} />
    )
    const dialog = screen.getByTestId('document-tags-dialog')
    expect(dialog).toHaveTextContent('Einreichplan_EG.pdf')
    expect(dialog).toHaveTextContent('Statik')
  })
})
