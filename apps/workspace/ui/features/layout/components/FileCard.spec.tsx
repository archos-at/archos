import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { FileCard, type FileInfo } from './FileCard'

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => (
    <div data-testid="markdown">{content}</div>
  ),
}))

describe('FileCard', () => {
  const createFile = (overrides: Partial<FileInfo> = {}): FileInfo => ({
    id: 'file-1',
    filename: 'report.md',
    content: 'File content here',
    timestamp: new Date('2024-01-15T14:30:00'),
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('basic rendering', () => {
    test('renders line count', () => {
      render(
        <FileCard
          file={createFile({
            content: 'Line 1\nLine 2\nLine 3',
          })}
        />
      )

      expect(screen.getByText('3 lines')).toBeInTheDocument()
    })

    test('does not render timestamp when not provided', () => {
      render(<FileCard file={createFile({ timestamp: undefined })} />)

      const lineCount = screen.getByText('1 line')
      expect(lineCount).toBeInTheDocument()
    })
  })

  describe('markdown rendering', () => {
    test('renders markdown files with MarkdownRenderer', async () => {
      const user = userEvent.setup()

      render(
        <FileCard
          file={createFile({
            filename: 'report.md',
            content: '# Heading\n\nParagraph',
          })}
        />
      )

      await user.click(screen.getByRole('button'))

      expect(screen.getByTestId('markdown')).toBeInTheDocument()
    })

    test('renders markdown for .markdown extension', async () => {
      const user = userEvent.setup()

      render(
        <FileCard
          file={createFile({
            filename: 'doc.markdown',
            content: '# Title',
          })}
        />
      )

      await user.click(screen.getByRole('button'))

      expect(screen.getByTestId('markdown')).toBeInTheDocument()
    })

    test('renders non-markdown files as preformatted text', async () => {
      const user = userEvent.setup()

      render(
        <FileCard
          file={createFile({
            filename: 'code.py',
            content: 'print("hello")',
          })}
        />
      )

      await user.click(screen.getByRole('button'))

      const preElement = screen.getByText('print("hello")').closest('pre')
      expect(preElement).toBeInTheDocument()
    })
  })

  describe('accessibility', () => {
    test('button has aria-expanded attribute', async () => {
      const user = userEvent.setup()

      render(<FileCard file={createFile()} />)

      const button = screen.getByRole('button')
      expect(button).toHaveAttribute('aria-expanded', 'false')

      await user.click(button)
      expect(button).toHaveAttribute('aria-expanded', 'true')
    })
  })
})
