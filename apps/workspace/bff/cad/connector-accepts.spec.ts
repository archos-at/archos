import { expect, it } from 'vitest'
import connector from '../../../../contracts/cad-connector.json'
import { inputItReads, takesToldTo } from './connector-accepts'

it('sends a field only a newer connector reads to one whose sync accepts it, and leaves it out for an older one', () => {
  const show = { mode: 'highlight', groups: [], zoom: false, bringsIntoView: false }
  expect(inputItReads('show', show, ['show.bringsIntoView'])).toEqual(show)
  expect(inputItReads('show', show, [])).toEqual({ mode: 'highlight', groups: [], zoom: false })
})

it('says what a piece may hold only to a connector that reads it, in the words of the contract', () => {
  expect(takesToldTo(['show.bringsIntoView', 'update'])).toEqual({})
  expect(takesToldTo(connector.examples.syncRequest.accepts)).toEqual({ takes: connector.examples.syncResponse.takes })
})
