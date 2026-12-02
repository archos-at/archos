import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { HtmlCodeFence } from './html-code-fence'

vi.mock('@/shared/components/CodeBlock', () => ({
  CodeBlock: ({ value }: { value: string }) => <pre data-testid="code">{value}</pre>,
}))
vi.mock('./html-view-frame', () => ({
  HtmlViewFrame: ({ source }: { source: { html: string } }) => (
    <div data-testid="html-view-frame">{source.html}</div>
  ),
}))

const SOURCE = '<h1>Hallo</h1>'

describe('HtmlCodeFence', () => {
  it('shows the source first', () => {
    render(<HtmlCodeFence source={SOURCE} isStreaming={false} />)

    expect(screen.getByTestId('code')).toHaveTextContent(SOURCE)
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    expect(screen.getByTestId('html-code-fence')).toHaveAttribute('data-mode', 'source')
  })

  it('toggles between the view and the source', async () => {
    const user = userEvent.setup()
    render(<HtmlCodeFence source={SOURCE} isStreaming={false} />)

    await user.click(screen.getByTestId('html-code-fence-view'))
    expect(screen.getByTestId('html-view-frame')).toHaveTextContent(SOURCE)
    expect(screen.queryByTestId('code')).toBeNull()

    await user.click(screen.getByTestId('html-code-fence-source'))
    expect(screen.getByTestId('code')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  })

  it('forces the source while streaming and offers no toggle', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<HtmlCodeFence source={SOURCE} isStreaming />)

    expect(screen.getByTestId('html-code-fence-view')).toBeDisabled()
    await user.click(screen.getByTestId('html-code-fence-view'))
    expect(screen.getByTestId('html-code-fence')).toHaveAttribute('data-mode', 'source')
    expect(screen.queryByTestId('html-view-frame')).toBeNull()

    rerender(<HtmlCodeFence source={SOURCE} isStreaming={false} />)
    expect(screen.getByTestId('html-code-fence-view')).toBeEnabled()
  })

  it('goes back to the source when a chosen view starts streaming again', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<HtmlCodeFence source={SOURCE} isStreaming={false} />)
    await user.click(screen.getByTestId('html-code-fence-view'))

    rerender(<HtmlCodeFence source={SOURCE} isStreaming />)

    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    expect(screen.getByTestId('code')).toBeInTheDocument()
  })
})
