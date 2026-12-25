import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PageHeader } from './page-header'

describe('PageHeader', () => {
  it('hides the description and compacts the title on a phone, and only there', () => {
    render(<PageHeader title="Files" subtitle="The documents of this project." />)
    const subtitle = screen.getByText('The documents of this project.')
    expect(subtitle.className.split(/\s+/)).toContain('phone:hidden')
    expect(subtitle.className.split(/\s+/)).not.toContain('hidden')
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.className).toContain('text-page-title')
    expect(title.className).toContain('phone:text-section')
  })

  it('keeps the description on a phone for a page that asks to, a page the tab bar does not name', () => {
    render(<PageHeader title="My memory" subtitle="What is kept about you." subtitleOnPhone />)
    expect(screen.getByText('What is kept about you.').className.split(/\s+/)).not.toContain('phone:hidden')
  })

  it('gives its room to the page where the bar above already names it, and keeps a title that says more', () => {
    const hidden = 'in-[[data-titled-above]]:max-md:sr-only'
    const { rerender } = render(<PageHeader title="Budgets" subtitle="What the office may spend." />)
    expect(screen.getByRole('banner').className).toContain(hidden)
    rerender(<PageHeader title="My memory" subtitle="What is kept about you." subtitleOnPhone />)
    expect(screen.getByRole('banner').className).not.toContain(hidden)
    expect(screen.getByRole('heading', { level: 1 }).className).toContain(hidden)
    rerender(<PageHeader title="brand-check" crumb="Skills" />)
    expect(screen.getByRole('heading', { level: 1 }).className).not.toContain(hidden)
  })
})
