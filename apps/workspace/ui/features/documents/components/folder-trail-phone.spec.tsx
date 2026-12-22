import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { PhoneFloatingBar } from '@/components/shell/phone-floating-bar'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { FolderBreadcrumbRow } from './folder-navigation'
import type { FolderItem } from '../file-types'

vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/p1/files' }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => true }))

const folder = (id: string, parentId: string | null, name: string): FolderItem => ({ id, parentId, name, path: `/${name}` })
const FOLDERS: FolderItem[] = [
  folder('a', null, 'Grundlagen'),
  folder('b', 'a', 'Gutachten'),
  folder('c', 'b', 'Nachreichungen 2026'),
  folder('d', 'c', 'Fluchtwegnachweise Tiefgarage'),
  folder('e', 'd', 'Rauchabschnittsbildung_Bauteil_C_Index-D'),
]

function renderAt(currentFolderId: string, onNavigate = vi.fn()) {
  render(
    <>
    <PhoneFloatingBar onChat={false} newChatHref="/app" back={null} />
    <ProjectSectionFrame projectId="p1" projectName="Holzbau Wien">
      <FolderBreadcrumbRow folders={FOLDERS} currentFolderId={currentFolderId} onNavigate={onNavigate} rootToolsElsewhere />
    </ProjectSectionFrame>
    </>
  )
  return onNavigate
}

describe('an opened folder on a phone', () => {
  it('stands in the bar, and its name opens the levels above, nearest first', async () => {
    const onNavigate = renderAt('e')
    await userEvent.click(screen.getByTestId('phone-folder'))
    const levels = await screen.findAllByRole('menuitem')
    expect(levels.map((level) => level.textContent)).toEqual(['Fluchtwegnachweise Tiefgarage', 'Nachreichungen 2026', 'Gutachten', 'Grundlagen', 'Documents'])
    await userEvent.click(levels[2]!)
    expect(onNavigate).toHaveBeenCalledWith('b')
  })

  it('goes one level up with the bar’s back button', async () => {
    const onNavigate = renderAt('a')
    await userEvent.click(screen.getByTestId('page-header-up'))
    expect(onNavigate).toHaveBeenCalledWith(null)
  })

  it('leaves no search of the whole app beside the folder’s own', () => {
    renderAt('a')
    expect(screen.queryByTestId('shell-search')).toBeNull()
  })
})
