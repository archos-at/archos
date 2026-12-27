// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { listRoomsQuerySchema, readRoomsRequestSchema, revertCorrectionRequestSchema, updateRoomRequestSchema } from './wire'

const TRIANGLE = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.2, 0.3],
]

describe('the rooms wire', () => {
  it('reads a page for the person who opened it unless the agent asks', () => {
    expect(readRoomsRequestSchema.parse({ page: 2 })).toEqual({ page: 2, trigger: 'opened' })
    expect(readRoomsRequestSchema.parse({ page: 2, trigger: 'agent' }).trigger).toBe('agent')
    expect(readRoomsRequestSchema.safeParse({ page: 2, trigger: 'scale' }).success).toBe(false)
    expect(readRoomsRequestSchema.safeParse({ page: 0 }).success).toBe(false)
  })

  it('takes a page of the query string as a number', () => {
    expect(listRoomsQuerySchema.parse({ page: '3' })).toEqual({ page: 3 })
    expect(listRoomsQuerySchema.parse({})).toEqual({})
  })

  it('corrects a room with an outline of three corners or more on the page, and the revision it was drawn on', () => {
    expect(updateRoomRequestSchema.parse({ points: TRIANGLE, expectedRevision: 2 })).toEqual({ points: TRIANGLE, expectedRevision: 2 })
    expect(updateRoomRequestSchema.safeParse({ points: TRIANGLE.slice(0, 2), expectedRevision: 2 }).success).toBe(false)
    expect(updateRoomRequestSchema.safeParse({ points: [[1.2, 0.1], ...TRIANGLE.slice(1)], expectedRevision: 2 }).success).toBe(false)
    expect(updateRoomRequestSchema.safeParse({ points: TRIANGLE }).success).toBe(false)
    expect(updateRoomRequestSchema.safeParse({ points: TRIANGLE, expectedRevision: 2, label: 'x' }).success).toBe(false)
  })

  it('undoes a correction with or without the revision', () => {
    expect(revertCorrectionRequestSchema.parse({})).toEqual({})
    expect(revertCorrectionRequestSchema.parse({ expectedRevision: 4 })).toEqual({ expectedRevision: 4 })
  })
})
