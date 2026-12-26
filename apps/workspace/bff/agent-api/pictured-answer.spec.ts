// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cadOperations } from './catalog/cad'
import { fromOperationResult } from './discovery-results'

const reading = cadOperations.find(({ name }) => name === 'cad-read')!
const picture = { mimeType: 'image/png', base64: 'iVBORw0KGgo=' }
const body = { answer: { image: 'returned as MCP image content #1', width: 1024, images: [picture, { mimeType: 'text/html', base64: 'PGI+' }] }, nextPageToken: null }
const answered = (page?: number) => fromOperationResult(reading, { status: 200, ok: true, body }, {}, null, { page })

describe('an answer with a picture', () => {
  it('gives the agent the picture to look at and keeps its bytes out of the text', () => {
    const [text, ...others] = answered().content
    expect(others).toEqual([{ type: 'image', mimeType: 'image/png', data: picture.base64 }])
    expect(JSON.stringify(text)).toContain('1024')
    expect(JSON.stringify(text)).not.toContain(picture.base64)
  })

  it('leaves the picture in the answer a script reads, which may put it into a file', () => {
    expect(answered().structuredContent).toEqual(body)
  })

  it('shows a picture once, not again on every page', () => {
    expect(answered(2).content).toHaveLength(1)
  })
})
