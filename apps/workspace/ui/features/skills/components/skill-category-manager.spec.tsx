import { describe, expect, test } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { SkillCategoryManager } from './skill-category-manager'

const category = { id: 'cat-1', name: 'Site' } as Parameters<typeof SkillCategoryManager>[0]['categories'][number]

const manager = (counts: Record<string, number>) => (
  <SkillCategoryManager
    open
    onOpenChange={() => {}}
    categories={[category]}
    counts={counts}
    onCreate={() => Promise.resolve(category)}
    onRename={() => Promise.resolve()}
    onDelete={() => Promise.resolve()}
    onChanged={() => {}}
  />
)

describe('removing a skill category', () => {
  test('the confirmation keeps the count it was asked with while the list reloads', () => {
    const { rerender } = render(manager({ 'cat-1': 3 }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove category “Site”' }))
    rerender(manager({}))
    expect(screen.getByText(/3 skills stand on it/)).toBeInTheDocument()
  })
})
