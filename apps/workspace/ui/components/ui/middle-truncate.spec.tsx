import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MiddleTruncate } from './middle-truncate'

describe('MiddleTruncate', () => {
  it('keeps the space at the cut: both halves preserve their white space', () => {
    const name = 'Lageplan Baufeld Nord Index C.pdf'
    render(<MiddleTruncate text={name} tail={12} />)

    const [, head, tail] = Array.from(screen.getByTitle(name).children)
    expect(tail.textContent?.startsWith(' ') || head.textContent?.endsWith(' ')).toBe(true)
    expect(head).toHaveClass('whitespace-pre')
    expect(tail).toHaveClass('whitespace-pre')
  })

  it('is read once, whole: the halves are for the eye only', () => {
    const name = 'Wohnanlage-Schlosspark_Grundriss_1OG_Index-C.pdf'
    render(<MiddleTruncate text={name} />)

    const line = screen.getByTitle(name)
    const [whole, ...halves] = Array.from(line.children)
    expect(whole).toHaveClass('sr-only')
    expect(whole).toHaveTextContent(name)
    expect(halves).toHaveLength(2)
    for (const half of halves) expect(half).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText(name)).toBe(whole)
  })

  it('cuts between words, so the tail after the ellipsis starts on one', () => {
    render(<MiddleTruncate text="Grundriss_1OG_C.pdf" tail={12} />)

    const [, head, tail] = Array.from(screen.getByTitle('Grundriss_1OG_C.pdf').children)
    expect(head).toHaveTextContent('Grundriss')
    expect(tail).toHaveTextContent('_1OG_C.pdf')
  })
})
