import { afterEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { dropAskFrame, holdAskFrame } from '@/features/chat/ask-frame'
import { mockFile } from './components/document-view/document-view.fixtures'
import { ComposerFrameChip } from './composer-frame-chip'
import { useFilePreviewStore } from './stores/file-preview-store'

afterEach(() => {
  dropAskFrame()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
})

describe('the chip above the composer for a held frame', () => {
  it('names a frame by its page, and a frame over the whole page as the whole page', () => {
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    holdAskFrame('doc-1', { region: { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, drawnOn: null })
    const { rerender } = render(<ComposerFrameChip />)
    expect(screen.getByTestId('composer-frame-chip')).toHaveTextContent('Frame · page 2')

    holdAskFrame('doc-1', { region: { page: 2, x: 0, y: 0, w: 1, h: 1 }, drawnOn: null })
    rerender(<ComposerFrameChip />)
    expect(screen.getByTestId('composer-frame-chip')).toHaveTextContent('Whole page · page 2')
  })

  it('names an element of a model by its name, else its class, and drops it on its cross', async () => {
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    holdAskFrame('doc-1', { element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH', name: 'Tür T03', ifcClass: 'IfcDoor', storey: null } })
    const user = userEvent.setup()
    const { rerender } = render(<ComposerFrameChip />)
    expect(screen.getByTestId('composer-frame-chip')).toHaveTextContent('Element · Tür T03')

    holdAskFrame('doc-1', { element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH', name: null, ifcClass: 'IfcDoor', storey: null } })
    rerender(<ComposerFrameChip />)
    expect(screen.getByTestId('composer-frame-chip')).toHaveTextContent('Element · IfcDoor')

    await user.click(screen.getByRole('button', { name: 'Ask without the element' }))
    rerender(<ComposerFrameChip />)
    expect(screen.queryByTestId('composer-frame-chip')).not.toBeInTheDocument()
  })

  it('quotes a passage, cut short, and drops it on its cross', async () => {
    useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false })
    holdAskFrame('doc-1', { passage: { text: `Die Fluchtweglänge\n darf ${'sehr '.repeat(20)}lang sein.` } })
    const user = userEvent.setup()
    const { rerender } = render(<ComposerFrameChip />)
    expect(screen.getByTestId('composer-frame-chip')).toHaveTextContent(/^Passage · “Die Fluchtweglänge darf sehr .*…”$/)

    await user.click(screen.getByRole('button', { name: 'Ask without the passage' }))
    rerender(<ComposerFrameChip />)
    expect(screen.queryByTestId('composer-frame-chip')).not.toBeInTheDocument()
  })
})
