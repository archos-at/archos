import { expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { ReceiptGlyph, ReceiptWord } from './swap'

const Copy = ({ done }: { done: boolean }) => (
  <button type="button">
    <ReceiptGlyph done={done}>
      <svg data-testid="idle" />
    </ReceiptGlyph>
    <ReceiptWord done={done} word="Copy" doneWord="Copied" />
  </button>
)

test('the control is named by the word that stands, though both keep their room', () => {
  const { rerender } = render(<Copy done={false} />)
  expect(screen.getByRole('button', { name: 'Copy' })).toHaveTextContent('CopyCopied')
  rerender(<Copy done />)
  expect(screen.getByRole('button', { name: 'Copied' })).toHaveTextContent('CopyCopied')
})

test('the glyph gives way to a tick', () => {
  const { rerender, container } = render(<Copy done={false} />)
  expect(screen.getByTestId('idle')).toBeInTheDocument()
  rerender(<Copy done />)
  expect(container.querySelector('.lucide-check')).not.toBeNull()
})
