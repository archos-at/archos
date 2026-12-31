import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProjectFoldersCard } from './project-folders-card'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({ fileUpload: { acceptedTypes: '.pdf', maxSize: 1, maxFiles: 1 } }),
}))

const card = (loading: boolean) => <ProjectFoldersCard rows={[]} documents={3} loading={loading} onFiles={() => undefined} />

describe('ProjectFoldersCard', () => {
  it('keeps a row while the folders load, and says there are none only once they have', () => {
    const { rerender } = render(card(true))
    const folders = screen.getByTestId('filing-project-folders')
    expect(folders.querySelectorAll('li')).toHaveLength(1)
    expect(folders.querySelector('li')?.textContent).toBe('')

    rerender(card(false))
    expect(folders.querySelectorAll('li')).toHaveLength(1)
    expect(folders.querySelector('li')?.textContent).not.toBe('')
  })
})
