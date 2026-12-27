/**
 * @vitest-environment node
 */
import { TaskNotFoundError } from '@a2a-js/sdk/errors'
import { describe, expect, it } from 'vitest'
import { jsonRpcResponse } from './http'

async function* breaksWith(error: Error) {
  yield { jsonrpc: '2.0', id: 7, result: {} }
  throw error
}

const lastEvent = async (error: Error, version: '1.0' | '0.3' = '1.0') => {
  const text = await jsonRpcResponse(breaksWith(error), version, 7).text()
  const data = text.split('\n').filter((line) => line.startsWith('data:'))
  return JSON.parse(data[data.length - 1].slice(5))
}

describe('an A2A stream that breaks off', () => {
  it('keeps the protocol error a blocking call would answer', async () => {
    expect(await lastEvent(new TaskNotFoundError('You are no longer a member of this organization.'))).toMatchObject({
      id: 7,
      error: { code: -32001, message: 'You are no longer a member of this organization.' },
    })
  })

  it('gives a 0.3 client the error without the data its version does not know', async () => {
    const { error } = await lastEvent(new TaskNotFoundError('Gone.'), '0.3')
    expect(error).toEqual({ code: -32001, message: 'Gone.' })
  })

  it('says how to go on after any other failure, without its own words', async () => {
    const { error } = await lastEvent(new Error('db password wrong'))
    expect(error).toMatchObject({ code: -32603, message: expect.stringContaining('GetTask') })
    expect(JSON.stringify(error)).not.toContain('password')
  })
})
