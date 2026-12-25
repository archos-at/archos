import { waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { render, screen } from '@/test-utils'

const listProjectModels = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/model-states-client', async (original) => ({ ...(await original<object>()), listProjectModels }))

import { useAskedModelStart } from './use-asked-model-start'

const MODEL: CadSharedModelView = {
  id: 'model-1',
  name: 'Lindengasse 12',
  documentId: 'doc-1',
  standing: {
    newest: { at: '2026-12-23T12:20:00Z', by: 'Anna Berger' },
    copying: { kind: 'on', since: '2026-11-01T08:00:00Z' },
    answers: { kind: 'newest' },
  },
  current: null,
}

function Start({ documentId }: { documentId: string | null }) {
  return <div data-testid="start">{useAskedModelStart('p-1', documentId)}</div>
}

test('starts a question about a copied model with what it answers, and one about another file with nothing', async () => {
  listProjectModels.mockResolvedValue([MODEL])
  const { rerender } = render(<Start documentId="doc-1" />)
  expect(await screen.findByRole('button', { name: 'Rooms and areas' })).toBeInTheDocument()

  rerender(<Start documentId="doc-2" />)
  await waitFor(() => expect(listProjectModels).toHaveBeenCalledTimes(2))
  expect(screen.getByTestId('start')).toBeEmptyDOMElement()
})

test('asks for no models without a question about a file', () => {
  listProjectModels.mockClear()
  render(<Start documentId={null} />)
  expect(listProjectModels).not.toHaveBeenCalled()
})
