import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ProjectStanding as Standing } from '@/lib/projects/project-standing-types'
import { ProjectStanding } from './project-standing'

const NOTHING: Standing = { projectId: 'p1', newDocuments: [], moreNew: false, yourPoints: 0, yourOverduePoints: 0 }
const PLAN = { id: 'd1', name: 'Grundriss EG.pdf' }
const NOTICE = { id: 'd2', name: 'Bescheid.pdf' }

describe('what is new and open, beside the question field of a project', () => {
  test('with nothing new and nothing open there is nothing to see', () => {
    render(<ProjectStanding standing={NOTHING} />)
    expect(screen.queryByTestId('project-standing')).toBeNull()
  })

  test('one new document opens itself', () => {
    render(<ProjectStanding standing={{ ...NOTHING, newDocuments: [PLAN] }} />)
    const link = screen.getByRole('link', { name: /^1 (new document|neues Dokument)$/ })
    expect(link).toHaveAttribute('href', '/app/projects/p1/files?doc=d1')
    expect(link).toHaveAttribute('title', PLAN.name)
  })

  test('several are named in a menu, each opening itself', async () => {
    render(<ProjectStanding standing={{ ...NOTHING, newDocuments: [PLAN, NOTICE] }} />)
    expect(screen.queryByText(PLAN.name)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^2 (new documents|neue Dokumente)$/ }))
    expect(screen.getAllByRole('menuitem').map((item) => [item.textContent, item.getAttribute('href')])).toEqual([
      [PLAN.name, '/app/projects/p1/files?doc=d1'],
      [NOTICE.name, '/app/projects/p1/files?doc=d2'],
    ])
  })

  test('more than the menu holds is said with a plus', () => {
    render(<ProjectStanding standing={{ ...NOTHING, newDocuments: [PLAN, NOTICE], moreNew: true }} />)
    expect(screen.getByTestId('standing-documents')).toHaveTextContent('2+')
  })

  test('the points lead to the open points, filtered to this person', () => {
    render(<ProjectStanding standing={{ ...NOTHING, yourPoints: 2 }} />)
    expect(screen.getByRole('link', { name: /^2 (open points for you|offene Punkte für Sie)$/ })).toHaveAttribute(
      'href',
      '/app/projects/p1/open-points?assignee=me'
    )
  })

  test('the points say how many are past their date', () => {
    const { rerender } = render(<ProjectStanding standing={{ ...NOTHING, yourPoints: 3, yourOverduePoints: 1 }} />)
    expect(screen.getByTestId('standing-points')).toHaveTextContent(/^3 (open points for you, 1 overdue|offene Punkte für Sie, 1 überfällig)$/)
    rerender(<ProjectStanding standing={{ ...NOTHING, yourPoints: 1 }} />)
    expect(screen.getByTestId('standing-points')).toHaveTextContent(/^1 (open point for you|offener Punkt für Sie)$/)
  })
})
