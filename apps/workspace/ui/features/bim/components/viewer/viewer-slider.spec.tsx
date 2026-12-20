import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { fireEvent } from '@testing-library/dom'
import { ViewerSlider } from './viewer-slider'

function slider(overrides: Partial<Parameters<typeof ViewerSlider>[0]> = {}) {
  const onChange = vi.fn()
  render(
    <ViewerSlider
      label="Schnitthöhe"
      min={-3}
      max={12}
      value={2.6}
      display="2,60 m"
      onChange={onChange}
      {...overrides}
    />
  )
  return { onChange }
}

describe('ViewerSlider', () => {
  it('hands back a number, so the caller never parses a string', () => {
    const { onChange } = slider()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '4.25' } })
    expect(onChange).toHaveBeenCalledWith(4.25)
  })

  it('stands upright beside a rail, with its value above the range', () => {
    slider({ orientation: 'vertical' })
    const range = screen.getByRole('slider', { name: 'Schnitthöhe' })
    expect(range).toHaveAttribute('aria-orientation', 'vertical')
    expect(range.className).toContain('[writing-mode:vertical-lr]')
    expect(screen.getByText('2,60 m').className).toContain('order-first')
  })
})
