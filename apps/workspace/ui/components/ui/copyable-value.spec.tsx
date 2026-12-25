import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CopyableValue } from './copyable-value'

const ID = '1kTvXnbbzCWw8lcMd1dR4o'

afterEach(() => vi.unstubAllGlobals())

describe('CopyableValue', () => {
  it('says in sight that the value was copied', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<CopyableValue value={ID} />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('Copied'))
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    expect(writeText).toHaveBeenCalledExactlyOnceWith(ID)
  })

  it.each([
    ['is missing', undefined],
    ['refuses', { writeText: () => Promise.reject(new Error('denied')) }],
  ])('asks for a copy by hand when the clipboard %s', async (_case, clipboard) => {
    vi.stubGlobal('navigator', { ...navigator, clipboard })
    render(<CopyableValue value={ID} />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('Please copy it by hand'))
    expect(screen.getByRole('button')).not.toHaveTextContent('Copied')
  })
})
