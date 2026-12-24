import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetTrail, linkFollowed } from '../../stores/page-trail'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

afterEach(() => forgetTrail())

describe('a page a link led to', () => {
  it('names the page it was opened from on its arrow, and still closes with the X', () => {
    const goBack = vi.fn()
    const onClose = vi.fn()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" placeLabel="Files" onClose={onClose} cameFrom={{ id: 'a', title: 'Handbook', goBack }} />)
    fireEvent.click(screen.getByRole('button', { name: /Handbook/ }))
    expect(goBack).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('document-view-close'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('says that the next one is on its way as soon as its link is pressed', () => {
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    expect(screen.queryByText('Opening …')).toBeNull()
    act(() => linkFollowed(mockFile, 'Handbook', 'next'))
    expect(screen.getByText('Opening …')).toBeInTheDocument()
  })
})
