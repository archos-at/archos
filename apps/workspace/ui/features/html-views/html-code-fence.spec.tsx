import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { HtmlCodeFence } from './html-code-fence'

vi.mock('@/shared/components/CodeBlock', () => ({
  CodeBlock: ({ value }: { value: string }) => <pre data-testid="code">{value}</pre>,
}))
const frame = vi.hoisted(() => ({ onStatus: null as null | ((status: string) => void) }))
vi.mock('./html-view-frame', () => ({
  HtmlViewFrame: ({ source, onStatus }: { source: { html: string }; onStatus: (status: string) => void }) => {
    frame.onStatus = onStatus
    return <div data-testid="html-view-frame">{source.html}</div>
  },
}))

const SOURCE = '<h1>Hallo</h1>'

describe('HtmlCodeFence', () => {
  it('shows the view, not the source', () => {
    render(<HtmlCodeFence source={SOURCE} isStreaming={false} />)

    expect(screen.getByTestId('html-code-fence')).toHaveAttribute('data-mode', 'view')
    expect(screen.getByTestId('html-view-frame')).toHaveTextContent(SOURCE)
    expect(screen.queryByTestId('code')).toBeNull()
  })

  it('keeps the source behind the more menu and comes back to the view', async () => {
    const user = userEvent.setup()
    render(<HtmlCodeFence source={SOURCE} isStreaming={false} />)
    act(() => frame.onStatus?.('ready'))

    await user.click(screen.getByTestId('html-view-more'))
    await user.click(await screen.findByTestId('html-code-fence-source'))
    expect(screen.getByTestId('code')).toHaveTextContent(SOURCE)
    expect(screen.queryByTestId('html-view-frame')).toBeNull()

    await user.click(screen.getByTestId('html-code-fence-view'))
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
  })

  it('shows a quiet placeholder, neither code nor frame, while the fence is written', () => {
    const { rerender } = render(<HtmlCodeFence source={SOURCE} isStreaming />)

    expect(screen.getByTestId('html-code-fence')).toHaveAttribute('data-mode', 'pending')
    expect(screen.queryByTestId('code')).toBeNull()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()

    rerender(<HtmlCodeFence source={SOURCE} isStreaming={false} />)
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
  })
})
