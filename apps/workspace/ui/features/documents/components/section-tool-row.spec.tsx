import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { ProjectSectionActions, ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { FilesHeaderControls } from './files-header-controls'
import { FolderBreadcrumbRow } from './folder-navigation'
import { ProjectUppyUpload } from './project-uppy-upload'
import type { FolderItem } from '../file-types'

vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/p1/files' }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({ authRequired: true, fileUpload: { acceptedTypes: '.pdf', maxFileSize: 100 * 1e6 } }),
}))

const FOLDERS: FolderItem[] = [{ id: 'a', parentId: null, name: 'Grundlagen', path: '/Grundlagen' }]

function renderRow({ width, filterCount = 0 }: { width: number; filterCount?: number }) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width, height: 32, top: 0, left: 0, right: width, bottom: 32, x: 0, y: 0, toJSON: () => ({}) })
  const onCreateFolder = vi.fn(async () => true)
  const onViewChange = vi.fn()
  render(
    <ProjectSectionFrame projectId="p1" projectName="Holzbau Wien">
      <ProjectSectionActions>
        <FilesHeaderControls
          phone={false}
          view="cards"
          onViewChange={onViewChange}
          binHref="/app/projects/p1/files?bin=1"
          filterCount={filterCount}
          renderFilter={(_compact, anchored) => (
            <>
              {anchored?.anchor}
              {anchored?.open && <div data-testid="filter-open" />}
            </>
          )}
          search={{ value: '', onChange: vi.fn(), onSubmit: vi.fn(), onClear: vi.fn() }}
          add={<ProjectUppyUpload onUpload={vi.fn()} isUploading={false} allowFolders newPage={{ creating: false, create: vi.fn() }} onNewFolder={vi.fn()} />}
        />
      </ProjectSectionActions>
      <FolderBreadcrumbRow folders={FOLDERS} currentFolderId={null} onNavigate={vi.fn()} onCreateFolder={onCreateFolder}>
        <button type="button">Select</button>
      </FolderBreadcrumbRow>
    </ProjectSectionFrame>
  )
  return { row: screen.getByTestId('files-tool-row'), onCreateFolder, onViewChange }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the Ablage’s tool row', () => {
  it('says on the ⋯ that filters are on, since the filter has no press of its own', () => {
    const { row } = renderRow({ width: 1100, filterCount: 2 })
    expect(within(row).getByRole('button', { name: 'More, 2 filters active' })).toBeInTheDocument()
  })

  it.each([1100, 700])('has one press that adds, named even where the row is %i px wide', (width) => {
    const { row } = renderRow({ width })
    expect(within(row).getByRole('button', { name: 'New' })).toHaveTextContent('New')
    expect(within(row).queryByRole('button', { name: /upload|page/i })).not.toBeInTheDocument()
  })
})
