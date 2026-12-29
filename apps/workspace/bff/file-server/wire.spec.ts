/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import contract from '../../../../contracts/file-server.json'
import {
  callResultSchema,
  connectRequestSchema,
  connectResponseSchema,
  FILE_SERVER_LIMITS,
  FILE_SERVER_PROTOCOL,
  FILE_SERVER_TOOLS,
  fromProgram,
  keepRequestSchema,
  linkRequestSchema,
  officeResponseSchema,
  syncRequestSchema,
  syncResponseSchema,
  toolInputSchemas,
  toolResultSchemas,
} from './wire'

const { examples, tools } = contract

describe('what the workspace and the program on the office’s server say to each other', () => {
  it('holds to the numbers of the contract', () => {
    expect(FILE_SERVER_LIMITS).toEqual(contract.limits)
    expect(FILE_SERVER_PROTOCOL).toBe(contract.protocol)
    expect(Object.keys(tools)).toEqual([...FILE_SERVER_TOOLS])
  })

  it('reads every example of the contract', () => {
    expect(officeResponseSchema.parse(examples.officeResponse)).toEqual(examples.officeResponse)
    expect(connectRequestSchema.parse(examples.connectRequest)).toMatchObject(examples.connectRequest)
    expect(connectResponseSchema.parse(examples.connectResponse)).toEqual(examples.connectResponse)
    expect(syncRequestSchema.parse(examples.syncRequest)).toEqual(examples.syncRequest)
    expect(syncResponseSchema.parse(examples.syncResponse)).toEqual(examples.syncResponse)
    expect(callResultSchema.parse(examples.resultCompleted)).toEqual(examples.resultCompleted)
    expect(callResultSchema.parse(examples.resultFailed)).toEqual(examples.resultFailed)
    for (const call of examples.syncResponse.calls) expect(toolInputSchemas.grep.parse(call.arguments)).toEqual(call.arguments)
  })

  it.each(FILE_SERVER_TOOLS)('reads the example answer of %s whole', (tool) => {
    expect(toolResultSchemas[tool].parse(tools[tool].example)).toEqual(tools[tool].example as never)
  })

  it.each(FILE_SERVER_TOOLS)('asks %s only for what the contract names', (tool) => {
    expect(Object.keys(toolInputSchemas[tool].shape).toSorted()).toEqual(Object.keys(tools[tool].input).toSorted())
  })

  it('leaves out characters the database cannot hold, wherever they stand', () => {
    const read = fromProgram(callResultSchema).parse({ outcome: 'completed', result: { files: [{ path: 'a\u0000.pdf', text: 'halb\ud800' }] } })
    expect(read).toEqual({ outcome: 'completed', result: { files: [{ path: 'a.pdf', text: 'halb\ufffd' }] } })
  })

  it('keeps at most fifty files at once, all of them on the server', () => {
    expect(keepRequestSchema.safeParse({ paths: Array(51).fill('/server/a/b.pdf') }).success).toBe(false)
    expect(keepRequestSchema.safeParse({ paths: ['/project/b.pdf'] }).success).toBe(false)
    expect(linkRequestSchema.safeParse({ serverId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b', folder: 'ü'.repeat(1001) }).success).toBe(false)
  })
})
