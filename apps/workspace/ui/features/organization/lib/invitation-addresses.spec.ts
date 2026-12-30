import { describe, expect, it } from 'vitest'
import { invitationAddresses, isAddress } from './invitation-addresses'

describe('the addresses in a pasted line', () => {
  it.each([
    ['one', 'maria@office.example', ['maria@office.example']],
    ['a list', 'maria@office.example, Jo@office.example;kim@office.example', ['maria@office.example', 'jo@office.example', 'kim@office.example']],
    ['spaces and lines', 'maria@office.example jo@office.example\nkim@office.example', ['maria@office.example', 'jo@office.example', 'kim@office.example']],
    ['names from a mail program', 'Maria Huber <maria@office.example>, "Jo Berg" <jo@office.example>', ['maria@office.example', 'jo@office.example']],
    ['the same twice', 'maria@office.example, MARIA@office.example,', ['maria@office.example']],
  ])('%s', (_, text, expected) => {
    expect(invitationAddresses(text)).toEqual(expected)
  })

  it('leaves a word that is no address for the form to name', () => {
    expect(invitationAddresses('maria, jo@office.example').filter((word) => !isAddress(word))).toEqual(['maria'])
  })
})
