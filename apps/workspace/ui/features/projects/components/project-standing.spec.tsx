import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { ProjectStanding } from './project-standing'

const standing = (total: number, openPoints: number) => ({
  projectId: 'p1',
  newDocuments: { total, newest: total > 0 ? [{ id: 'd1', name: 'Grundriss EG.pdf' }] : [] },
  openPoints,
})

test('a project where nothing waits shows no launcher', () => {
  render(<ProjectStanding standing={standing(0, 0)} />)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
})

test('the new documents open as a list, each leading to its file', async () => {
  render(<ProjectStanding standing={standing(3, 0)} />)
  expect(screen.queryByText('Grundriss EG.pdf')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '3 new documents' }))
  expect(screen.getByRole('link', { name: 'Grundriss EG.pdf' })).toHaveAttribute('href', '/app/projects/p1/files?doc=d1')
  expect(screen.getByRole('link', { name: 'All documents' })).toHaveAttribute('href', '/app/projects/p1/files')
})

test('the open points lead to the reader’s own', () => {
  render(<ProjectStanding standing={standing(0, 1)} />)
  expect(screen.getByRole('link', { name: '1 open point for you' })).toHaveAttribute('href', '/app/projects/p1/files/open-points?assignee=me')
})
