import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CopyableValue } from './copyable-value'

const ID = '1kTvXnbbzCWw8lcMd1dR4o'

afterEach(() => vi.unstubAllGlobals())

describe('CopyableValue', () => {
  it('stays quiet when the clipboard is unavailable — the value is on screen in full', () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    render(<CopyableValue value={ID} />)
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
