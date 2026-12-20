/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { parseTasksView } from './tasks-view'

describe('parseTasksView', () => {
  test('the list is the default for anything that is not a view', () => {
    expect(parseTasksView(undefined)).toBe('list')
    expect(parseTasksView('nonsense')).toBe('list')
  })
})
