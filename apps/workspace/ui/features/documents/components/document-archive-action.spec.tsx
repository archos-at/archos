import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { DocumentArchiveAction } from './document-archive-action'

describe('DocumentArchiveAction', () => {
  it('does not archive on the first click', async () => {
    const onArchive = vi.fn()
    render(<DocumentArchiveAction filename="Aktenvermerk.pdf" onArchive={onArchive} />)

    await userEvent.click(screen.getByTestId('document-lifecycle-archive'))

    expect(onArchive).not.toHaveBeenCalled()
    expect(await screen.findByTestId('document-archive-consequences')).toBeInTheDocument()
  })
})
