import { expect, test } from 'vitest'
import { toolActOf } from './tool-act'

test.each([
  ['gmail_create_draft', 'create', 'draft'],
  ['notion-search', 'search', null],
  ['slackSendMessage', 'send', 'message'],
  ['list_events', 'read', 'event'],
  ['update-page', 'change', 'page'],
])('%s says what it does', (tool, verb, thing) => {
  expect(toolActOf(tool)).toEqual({ verb, thing })
})

test('a tool that also deletes is said to delete', () => {
  expect(toolActOf('move_or_delete_file')).toEqual({ verb: 'delete', thing: 'file' })
})

test('a name without a known verb is left to speak for itself', () => {
  expect(toolActOf('whoami')).toBeNull()
})
