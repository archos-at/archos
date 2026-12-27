import { configure, findByText, getByText, getConfig, waitFor, within } from '@testing-library/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { printThePageOnceReadWhilePolling } from './poll-errors'

const ON_THE_PAGE = 'Baugrube'
const SHORT_WAIT = { timeout: 120, interval: 10 }

const messageOf = async (waiting: Promise<unknown>): Promise<string> =>
  waiting.then(
    () => 'found',
    (error: Error) => error.message,
  )

describe('an element a poll does not find', () => {
  const configured = getConfig()
  const print = vi.fn(configured.getElementError)

  beforeEach(() => {
    print.mockClear()
    configure({ getElementError: printThePageOnceReadWhilePolling(print, getConfig) })
    document.body.innerHTML = '<main><section><p>Baugrube</p></section></main>'
  })
  afterEach(() => configure({ getElementError: configured.getElementError }))

  it('prints no page while the element is still to come', async () => {
    setTimeout(() => {
      document.body.innerHTML += '<p>Aushub</p>'
    }, 40)
    await findByText(document.body, 'Aushub', {}, { timeout: 2_000, interval: 5 })
    expect(print).not.toHaveBeenCalled()
  })

  it('prints the page once the wait is over, as the library does', async () => {
    const wait = () => messageOf(findByText(document.body, 'Aushub', {}, SHORT_WAIT))
    const lazy = await wait()
    configure({ getElementError: print })
    expect(lazy).toBe(await wait())
    expect(lazy).toContain('Unable to find an element with the text: Aushub')
    expect(lazy.split(ON_THE_PAGE)).toHaveLength(3)
  })

  it('prints the part of the page the query looked in, beside the page the wait watched', async () => {
    const message = await messageOf(waitFor(() => within(document.querySelector('section')!).getByText('Aushub'), SHORT_WAIT))
    expect(message.match(/<section>/g)).toHaveLength(2)
    expect(message.match(/<main>/g)).toHaveLength(1)
  })

  it('prints at once outside a wait, before the case cleans the page away', () => {
    expect(() => getByText(document.body, 'Aushub')).toThrow(ON_THE_PAGE)
    expect(print).toHaveBeenCalledTimes(1)
  })
})

it('every DOM spec polls this way', async () => {
  const error = await waitFor(() => {
    try {
      return getByText(document.body, 'nowhere')
    } catch (thrown) {
      return thrown as Error
    }
  })
  expect(Object.getOwnPropertyDescriptor(error, 'message')?.get).toBeTypeOf('function')
})
