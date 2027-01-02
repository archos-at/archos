import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { NormRefFooter } from './card-kit'

const viewer = vi.hoisted(() => vi.fn())
vi.mock('@/features/knowledge/components/pdf-viewer-dialog', () => ({
  PdfViewerDialog: (props: { fileName: string; page?: number | null; highlight?: string | null }) => {
    viewer(props)
    return <div role="dialog" aria-label="viewer" />
  },
}))
vi.mock('@/features/knowledge/lib/use-corpus-files', () => ({
  useCorpusFiles: () => [
    { fileName: 'rl-2-2023-text-0123456789ab.pdf', displayTitle: 'Richtlinie 2, Ausgabe Mai 2023', state: 'ingested' },
  ],
}))

const EXCERPT = 'Fluchtwege müssen eine lichte Breite von mindestens 1,20 m aufweisen.'

describe('NormRefFooter', () => {
  it('opens the cited regulation at the quoted passage, which the viewer finds without a page (#1872)', async () => {
    render(
      <NormRefFooter
        reference={{ document: 'Richtlinie 2', edition: 'Ausgabe Mai 2023', section: 'Pkt. 3.1', excerpt: EXCERPT }}
      />,
    )

    await userEvent.click(screen.getByRole('button'))

    expect(viewer).toHaveBeenLastCalledWith(
      expect.objectContaining({ fileName: 'rl-2-2023-text-0123456789ab.pdf', highlight: EXCERPT }),
    )
  })
})
