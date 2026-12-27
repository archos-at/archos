// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { placeOfDocument } from './canvas-activity'

const DOC = '00000000-0000-4000-8000-0000000000d1'

describe('where a marked document is opened', () => {
  it('takes the shelf and project the card names, and asks nobody', async () => {
    const lookup = vi.fn()

    await expect(
      placeOfDocument({ id: DOC, name: 'Grundriss.pdf', shelf: 'project', project_id: 'p1' }, null, lookup)
    ).resolves.toEqual({ source: 'project', projectId: 'p1' })
    await expect(placeOfDocument({ id: DOC, name: 'Grundriss.pdf', shelf: 'session' }, 'p9', lookup)).resolves.toEqual({
      source: 'session',
      projectId: null,
    })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('reads the project of a card stored before it named one, the chat first', async () => {
    const lookup = vi.fn(async () => 'p2')

    await expect(placeOfDocument({ id: DOC, name: 'Grundriss.pdf' }, 'p1', lookup)).resolves.toEqual({
      source: 'project',
      projectId: 'p1',
    })
    expect(lookup).not.toHaveBeenCalled()
    await expect(placeOfDocument({ id: DOC, name: 'Grundriss.pdf' }, null, lookup)).resolves.toEqual({
      source: 'project',
      projectId: 'p2',
    })
  })

  it('opens an older card in the personal chat as its attachment when no project holds the document', async () => {
    await expect(placeOfDocument({ id: DOC, name: 'Grundriss.pdf' }, null, async () => null)).resolves.toEqual({
      source: 'session',
      projectId: null,
    })
  })
})
