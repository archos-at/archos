import { render, screen } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { Button } from './button'
import { CONTROL_HEIGHT } from './control-height'
import { Input } from './input'
import { Select, SelectTrigger, SelectValue } from './select'

const heights = (element: Element): string[] =>
  element.className.split(' ').filter((token) => /^(pointer-coarse:)?(data-\[size=default\]:)?h-\d+$/.test(token))

describe('a button standing in a field row', () => {
  it('has the height of the input and of the select beside it', () => {
    render(
      <>
        <Input aria-label="Name" />
        <Select>
          <SelectTrigger aria-label="Kind">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <Button size="field">Show</Button>
      </>
    )
    const field = CONTROL_HEIGHT.field.split(' ')
    const select = heights(screen.getByRole('combobox')).filter((token) => token.includes('size=default'))

    expect(heights(screen.getByRole('button'))).toEqual(field)
    expect(heights(screen.getByRole('textbox'))).toEqual(field)
    expect(select.map((token) => token.replace('data-[size=default]:', ''))).toEqual(field)
  })
})
