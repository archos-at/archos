import { useRef } from 'react'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { AnswerOutline, MIN_SECTIONS, outlineHeadings } from './AnswerOutline'

const report = (sections: number): string =>
  Array.from({ length: sections }, (_, index) => `## Abschnitt ${index + 1}\n\nText ${index + 1}.\n\n### Unterpunkt ${index + 1}\n\nMehr.`).join('\n\n')

describe('outlineHeadings', () => {
  it('lists sections and sub-sections of a report, in order', () => {
    expect(outlineHeadings(report(MIN_SECTIONS)).map((heading) => heading.text)).toEqual(
      Array.from({ length: MIN_SECTIONS }, (_, index) => [`Abschnitt ${index + 1}`, `Unterpunkt ${index + 1}`]).flat()
    )
  })

  it('does not take a heading inside a code fence for a section', () => {
    expect(outlineHeadings('```\n## Eins\n## Zwei\n## Drei\n## Vier\n```')).toEqual([])
  })
})

const Answer = ({ markdown, enabled = true }: { markdown: string; enabled?: boolean }) => {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <AnswerOutline markdown={markdown} scopeRef={ref} enabled={enabled}>
      <div ref={ref}>
        <MarkdownRenderer content={markdown} />
      </div>
    </AnswerOutline>
  )
}

describe('the section list of an answer', () => {
  it('closes and scrolls to the section that was picked, inside this answer', async () => {
    const user = userEvent.setup()
    const scrolled: string[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this.id)
    }
    try {
      render(<Answer markdown={report(4)} />)
      await user.click(screen.getByTestId('outline-entry'))
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abschnitt 3' }))

      await vi.waitFor(() => expect(scrolled).toEqual(['abschnitt-3']))
      expect(screen.getByRole('heading', { name: 'Abschnitt 3' }).style.scrollMarginTop).toContain('--chat-toolbar-clear')
      expect(screen.queryByRole('dialog')).toBeNull()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})
