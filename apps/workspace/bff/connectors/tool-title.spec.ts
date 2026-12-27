import { describe, expect, it } from 'vitest'
import { toolTitleOf } from './tool-title'

describe('what a tool is called for a person', () => {
  it.each([
    ['delete_file', 'Delete file'],
    ['notion-create-pages', 'Notion create pages'],
    ['getFileById', 'Get file by ID'],
  ])('spells the name %s out where the service gives no title', (name, title) => {
    expect(toolTitleOf({ name, title: null })).toBe(title)
  })

  it('keeps the title the service gives', () => {
    expect(toolTitleOf({ name: 'share_file', title: 'Share with a person' })).toBe('Share with a person')
  })
})
