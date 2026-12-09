import { describe, expect, it, vi } from 'vitest'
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

  it('shows a quiet placeholder, neither code nor frame, while the fence is written', () => {
    const { rerender } = render(<HtmlCodeFence source={SOURCE} isStreaming />)

    expect(screen.getByTestId('html-code-fence')).toHaveAttribute('data-mode', 'pending')
    expect(screen.queryByTestId('code')).toBeNull()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()

    rerender(<HtmlCodeFence source={SOURCE} isStreaming={false} />)
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
  })
})
