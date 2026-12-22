import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { ProjectStanding } from './project-standing'
import type { ProjectStanding as Standing } from '@/lib/projects/project-standing-types'

const EMPTY: Standing = { projectId: 'p1', documents: [], points: [] }

describe('where a project stands, under its empty chat', () => {
  test('a document opens itself, and one a colleague added since is marked', () => {
    render(
      <ProjectStanding
        standing={{
          ...EMPTY,
          documents: [
            { id: 'd1', name: 'Grundriss EG.pdf', createdAt: '2026-12-01T10:00:00.000Z', isNew: true },
            { id: 'd2', name: 'Bescheid.pdf', createdAt: '2026-11-01T10:00:00.000Z', isNew: false },
          ],
        }}
      />
    )
    const [first, second] = screen.getAllByTestId('standing-document')
    expect(first).toHaveAttribute('href', '/app/projects/p1/files?doc=d1')
    expect(first).toHaveTextContent(/New to you|Neu für Sie/)
    expect(second).not.toHaveTextContent(/New to you|Neu für Sie/)
  })

  test('a point opens at its mark and says whose it is and that it is late', () => {
    render(
      <ProjectStanding
        standing={{
          ...EMPTY,
          points: [
            { id: 'a1', document: { id: 'd1', name: 'Grundriss EG.pdf' }, text: 'Fluchtweg prüfen', dueOn: '2026-12-01', overdue: true, assignee: 'you' },
          ],
        }}
      />
    )
    const point = screen.getByTestId('standing-point')
    const url = new URL(point.getAttribute('href')!, 'http://x')
    expect(url.searchParams.get('doc')).toBe('d1')
    expect(url.search).toContain('a1')
    expect(point).toHaveTextContent(/overdue since|überfällig seit/)
    expect(point).toHaveTextContent(/For you|Für Sie/)
  })

  test('a point from a chat opens as itself, not on a document', () => {
    render(
      <ProjectStanding
        standing={{ ...EMPTY, points: [{ id: 'i1', document: null, text: 'Fluchtweg', dueOn: null, overdue: false, assignee: { name: 'Bert' } }] }}
      />
    )
    expect(screen.getByTestId('standing-point')).toHaveAttribute('href', '/app/projects/p1/files/open-points?issue=i1')
    expect(screen.getByTestId('standing-point')).toHaveTextContent(/Bert.*(From a chat|Aus einem Chat)/)
  })

  test('an empty project says what will appear, and still leads to both places', () => {
    render(<ProjectStanding standing={EMPTY} />)
    expect(screen.getByText(/No documents yet|Noch keine Dokumente/)).toBeInTheDocument()
    expect(screen.getByText(/Nothing open|Nichts offen/)).toBeInTheDocument()
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/app/projects/p1/files',
      '/app/projects/p1/files/open-points',
    ])
  })
})
