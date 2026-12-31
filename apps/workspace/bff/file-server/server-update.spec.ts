import { describe, expect, it } from 'vitest'
import { saidOrByHand, serverUpdate } from './server-update'
import type { ReportedUpdate } from './wire'

const stuck: ReportedUpdate = { version: '0.2.0', state: 'stuck', problem: 'update_failed', host: 'downloads.example.com' }

describe('how a server stands with the version that is offered', () => {
  it('is up to date once it runs that version or a later one', () => {
    expect(serverUpdate('0.2.0', stuck, '0.2.0')).toMatchObject({ state: 'current', version: '0.2.0', problem: null })
    expect(serverUpdate('0.3.0', null, '0.2.0')).toMatchObject({ state: 'current', version: '0.3.0' })
  })

  it('is what the program said of exactly that version', () => {
    expect(serverUpdate('0.1.0', stuck, '0.2.0')).toEqual(stuck)
    expect(serverUpdate('0.1.0', stuck, '0.3.0')).toBeNull()
    expect(serverUpdate('0.1.0', null, '0.2.0')).toBeNull()
  })

  it('is fetched by hand where the program is too old to say anything', () => {
    const offered = { version: '0.2.0' }
    expect(serverUpdate('0.1.0', saidOrByHand(undefined, offered), '0.2.0')).toMatchObject({ state: 'by_hand', version: '0.2.0' })
    expect(saidOrByHand(null, offered)).toBeNull()
    expect(saidOrByHand(stuck, offered)).toEqual(stuck)
    expect(saidOrByHand(undefined, null)).toBeNull()
  })

  it('is not guessed where no release is known or the program was built by hand', () => {
    expect(serverUpdate('0.1.0', stuck, null)).toBeNull()
    expect(serverUpdate('built-by-hand', null, '0.2.0')).toBeNull()
  })
})
