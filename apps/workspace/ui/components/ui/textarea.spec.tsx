import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Textarea } from './textarea'

describe('Ctrl+Enter in a field of several lines', () => {
  it('saves where the field says what that is, and Enter alone stays a new line', async () => {
    const user = userEvent.setup()
    const save = vi.fn()
    render(<Textarea aria-label="Note" onCommit={save} />)
    await user.type(screen.getByLabelText('Note'), 'one{Enter}two')
    expect(save).not.toHaveBeenCalled()
    await user.keyboard('{Control>}{Enter}{/Control}')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(save).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('Note')).toHaveValue('one\ntwo')
  })

  it('presses the button of its form, which does nothing while it is disabled', async () => {
    const user = userEvent.setup()
    const submit = vi.fn()
    function Form() {
      const [text, setText] = useState('')
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit(text)
          }}
        >
          <Textarea aria-label="Note" value={text} onChange={(event) => setText(event.target.value)} />
          <button type="submit" disabled={text === ''}>
            Save
          </button>
        </form>
      )
    }
    render(<Form />)
    await user.click(screen.getByLabelText('Note'))
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(submit).not.toHaveBeenCalled()
    await user.keyboard('done{Control>}{Enter}{/Control}')
    expect(submit).toHaveBeenCalledExactlyOnceWith('done')
  })

  it('leaves the key to a field that uses it itself', async () => {
    const user = userEvent.setup()
    const save = vi.fn()
    render(<Textarea aria-label="Note" onCommit={save} onKeyDown={(event) => event.preventDefault()} />)
    await user.click(screen.getByLabelText('Note'))
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(save).not.toHaveBeenCalled()
  })
})
