import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible'

function Disclosure({ gap, forceMount, defaultOpen = false }: { gap?: string; forceMount?: true; defaultOpen?: boolean }) {
  return (
    <Collapsible defaultOpen={defaultOpen} style={gap ? { display: 'flex', flexDirection: 'column', rowGap: gap } : undefined}>
      <CollapsibleTrigger>More</CollapsibleTrigger>
      <CollapsibleContent forceMount={forceMount} data-testid="body">
        the rest
      </CollapsibleContent>
    </Collapsible>
  )
}

const press = () => userEvent.click(screen.getByRole('button', { name: 'More' }))
const body = () => screen.getByTestId('body')

describe('Collapsible', () => {
  it('knows the gap its stack sets before the body, for the closed frame to give back', async () => {
    render(<Disclosure gap="12px" />)
    await press()
    expect(body().style.getPropertyValue('--collapsible-gap')).toBe('12px')
  })

  it('has no gap to give back in a parent that sets none', async () => {
    render(<Disclosure />)
    await press()
    expect(body().style.getPropertyValue('--collapsible-gap')).toBe('0px')
  })

  it('folds only a body that was open: one mounted closed has nothing to fold', async () => {
    render(<Disclosure forceMount />)
    expect(body()).not.toHaveAttribute('data-opened')
    await press()
    await press()
    expect(body()).toHaveAttribute('data-state', 'closed')
    expect(body()).toHaveAttribute('data-opened')
  })

  it('takes no press once it is closed, also while it still folds', async () => {
    render(<Disclosure forceMount defaultOpen />)
    expect(body()).not.toHaveAttribute('inert')
    await press()
    expect(body()).toHaveAttribute('inert')
  })

  it('can fold a body that started open', () => {
    render(<Disclosure defaultOpen />)
    expect(body()).toHaveAttribute('data-opened')
  })
})
