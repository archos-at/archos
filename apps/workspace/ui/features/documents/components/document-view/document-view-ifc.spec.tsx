import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

vi.mock('@/features/bim/components/model-view', () => ({
  ModelView: ({ model, narrow }: { model: { view: { model?: string } }; narrow: boolean }) => (
    <div data-testid="model-view" data-narrow={String(narrow)} data-model={model.view.model ?? ''} />
  ),
}))

const lookups = vi.hoisted(() => ({ project: [] as (string | null)[], shelf: [] as (string | null)[] }))

vi.mock('@/features/bim/hooks/use-bim-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useProjectBimModels: (projectId: string | null) => {
    lookups.project.push(projectId)
    return { data: null, isLoading: projectId !== null, error: null, reload: () => {} }
  },
  useDocumentBimModel: (documentId: string | null) => {
    lookups.shelf.push(documentId)
    return { data: null, isLoading: documentId !== null, error: null, reload: () => {} }
  },
}))

beforeEach(() => {
  lookups.project.length = 0
  lookups.shelf.length = 0
})

describe('DocumentView', () => {
  describe('an .ifc previews as the building', () => {
    const modelFile = {
      ...mockFile,
      id: 'doc-ifc',
      filename: 'Haus-A.ifc',
      displayName: null,
      contentType: 'application/octet-stream',
    }

    it('opens the model in the one view instead of the "no inline preview" mock', async () => {
      render(<DocumentView placement="page" file={modelFile} projectId="proj-1" />)

      expect(await screen.findByTestId('model-view')).toBeDefined()
      expect(lookups.project).toContain('proj-1')
      expect(lookups.shelf.every((id) => id === null)).toBe(true)
      expect(screen.queryByText(/no inline preview/i)).toBeNull()
    })

    it('reads the format from the NAME, not from a tag a model may carry', async () => {
      render(
        <DocumentView placement="page"
          file={{ ...modelFile, filename: 'Grundriss EG.ifc', tags: ['Grundriss'] }}
          projectId="proj-1"
        />
      )
      expect(await screen.findByTestId('model-view')).toBeDefined()
    })

    it('previews the building in the org Archiv too, which has no project', async () => {
      render(<DocumentView placement="page" file={modelFile} />)

      expect(await screen.findByTestId('model-view')).toBeDefined()
      expect(lookups.shelf).toContain('doc-ifc')
      expect(lookups.project.every((id) => id === null)).toBe(true)
      expect(screen.queryByText(/no inline preview/i)).toBeNull()
    })

    it('opens beside the chat in the same view, not in a stage of its own', async () => {
      render(<DocumentView placement="beside" file={modelFile} projectId="proj-1" />)
      expect(await screen.findByTestId('model-view')).toBeDefined()
      expect(screen.getByTestId('document-view')).toBeDefined()
    })

    it('never routes an ordinary document to the viewport, nor looks a model up for it', () => {
      render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
      expect(screen.queryByTestId('model-view')).toBeNull()
      expect(lookups.project.every((id) => id === null)).toBe(true)
      expect(lookups.shelf.every((id) => id === null)).toBe(true)
    })
  })
})
