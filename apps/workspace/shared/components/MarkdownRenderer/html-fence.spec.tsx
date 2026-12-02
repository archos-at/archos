import { render, screen } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { AgentAuthoredMarkdown } from './agent-authored-context'
import { MarkdownRenderer } from './MarkdownRenderer'

const FENCE = '```html\n<h1>Hallo</h1>\n```'

const BUDGET = { timeout: 8000 }

describe('an html fence', () => {
  it('stays a plain code block outside an agent answer', async () => {
    render(<MarkdownRenderer content={FENCE} />)

    expect(screen.getByText(/<h1>Hallo<\/h1>/)).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByTestId('html-code-fence')).toBeNull()
    expect(screen.queryByTestId('html-code-fence-view')).toBeNull()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  })

  it('offers the view toggle inside an agent answer, source first', async () => {
    render(
      <AgentAuthoredMarkdown>
        <MarkdownRenderer content={FENCE} />
      </AgentAuthoredMarkdown>
    )

    const fence = await screen.findByTestId('html-code-fence', undefined, BUDGET)
    expect(fence).toHaveAttribute('data-mode', 'source')
    expect(screen.getByTestId('html-code-fence-view')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  }, 15000)

  it('leaves other fences alone inside an agent answer', async () => {
    render(
      <AgentAuthoredMarkdown>
        <MarkdownRenderer content={'```typescript\nconst a = 1\n```'} />
      </AgentAuthoredMarkdown>
    )

    expect(screen.getByText(/const a = 1/)).toBeInTheDocument()
    expect(screen.queryByTestId('html-code-fence')).toBeNull()
  })

  it('keeps the source while the fence is still being written', async () => {
    render(
      <AgentAuthoredMarkdown>
        <MarkdownRenderer content={'```html\n<h1>Hal'} isStreaming />
      </AgentAuthoredMarkdown>
    )

    const fence = await screen.findByTestId('html-code-fence', undefined, BUDGET)
    expect(fence).toHaveAttribute('data-mode', 'source')
    expect(screen.getByTestId('html-code-fence-view')).toBeDisabled()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  }, 15000)
})
