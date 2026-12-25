import { fireEvent, render, screen, within } from '@/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { PlanDocument } from '@/lib/runs/plan-documents'
import { DocumentsDialog } from './DocumentsDialog'

const documents: PlanDocument[] = [
  { name: 'einreichplan_v3.pdf', title: 'Einreichplan', shelf: 'project' },
  { name: 'Brandschutzkonzept.pdf', shelf: 'project' },
  { name: 'OIB-RL 2 Leitfaden.pdf', title: 'Leitfaden OIB 2', shelf: 'office_shelf' },
]

const rows = () => screen.getAllByTestId('documents-row')

describe('DocumentsDialog', () => {
  it('lists every document under its title and reads the roles it was given', () => {
    render(
      <DocumentsDialog
        open
        onOpenChange={() => undefined}
        documents={documents}
        basis={['einreichplan_v3.pdf']}
        excluded={['brandschutzkonzept.pdf']}
        onChange={() => undefined}
      />
    )
    expect(screen.getByTestId('documents-dialog')).toBeInTheDocument()
    expect(rows()).toHaveLength(3)
    expect(rows()[0]).toHaveAttribute('data-role', 'basis')
    expect(rows()[0]).toHaveTextContent('Einreichplan')
    expect(rows()[1]).toHaveAttribute('data-role', 'excluded')
    expect(rows()[2]).not.toHaveAttribute('data-role')
  })

  it('names a row Read or Excluded, never both, and clears it on a second press', () => {
    const onChange = vi.fn()
    render(
      <DocumentsDialog
        open
        onOpenChange={() => undefined}
        documents={documents}
        basis={['einreichplan_v3.pdf']}
        excluded={[]}
        onChange={onChange}
      />
    )
    const first = rows()[0]
    fireEvent.click(within(first).getByRole('button', { name: /Exclude: Einreichplan/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      basis: [],
      excluded: ['einreichplan_v3.pdf'],
    })
    fireEvent.click(within(first).getByRole('button', { name: /Read in full: Einreichplan/ }))
    expect(onChange).toHaveBeenLastCalledWith({ basis: [], excluded: [] })
  })

  it('filters by title and by file name', () => {
    render(
      <DocumentsDialog
        open
        onOpenChange={() => undefined}
        documents={documents}
        basis={[]}
        excluded={[]}
        onChange={() => undefined}
      />
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Search documents' }), {
      target: { value: 'oib' },
    })
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveTextContent('Leitfaden OIB 2')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search documents' }), {
      target: { value: 'nichts' },
    })
    expect(screen.queryAllByTestId('documents-row')).toHaveLength(0)
    expect(screen.getByText('No documents match.')).toBeInTheDocument()
  })
})
