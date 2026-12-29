import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { FieldShell } from './index'

describe('FieldShell', () => {
  it('says a problem where the description stood, so the form keeps its height', () => {
    const field = (errors: string[]) => (
      <FieldShell description="Shown to your colleagues" errors={errors}>
        <input aria-label="Name" />
      </FieldShell>
    )
    const { rerender } = render(field([]))
    const description = screen.getByText('Shown to your colleagues')
    const place = [...description.parentElement!.children].indexOf(description)
    rerender(field(['Required']))
    expect(screen.queryByText('Shown to your colleagues')).not.toBeInTheDocument()
    const problem = screen.getByRole('alert')
    expect(problem).toHaveTextContent('Required')
    expect([...problem.parentElement!.children].indexOf(problem)).toBe(place)
  })
})
