import { describe, expect, it } from 'vitest'
import { ME, userIdOf, withAssigneeNamed } from './me'

describe('userIdOf', () => {
  it('reads "me" as the caller and leaves every other id as it is named', () => {
    expect(userIdOf(ME, { userId: 'user_1' })).toBe('user_1')
    expect(userIdOf('user_2', { userId: 'user_1' })).toBe('user_2')
  })
})

describe('withAssigneeNamed', () => {
  it('names the caller for "me" and keeps nobody and nothing said apart', () => {
    const caller = { userId: 'user_1' }
    expect(withAssigneeNamed({ body: 'x', assigneeUserId: ME }, caller)).toEqual({ body: 'x', assigneeUserId: 'user_1' })
    expect(withAssigneeNamed({ assigneeUserId: null }, caller)).toEqual({ assigneeUserId: null })
    const unassigned: { body: string; assigneeUserId?: string } = { body: 'x' }
    expect(withAssigneeNamed(unassigned, caller)).toEqual({ body: 'x' })
  })
})
