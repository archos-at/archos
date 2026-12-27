// @disk-inputs: public/art/**
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import manifest from '@/lib/art/art.json'
import { artImage, type ArtId } from '@/lib/art'

const PUBLIC = path.resolve(__dirname, '../../../public')
const ids = Object.keys(manifest.art) as ArtId[]

describe('the app art manifest', () => {
  it('names only files that exist in public/art', () => {
    for (const id of ids) {
      for (const f of artImage(id)
        .srcSet.split(', ')
        .map((s) => s.split(' ')[0])) {
        expect(fs.existsSync(path.join(PUBLIC, f.replace(/\?.*$/, ''))), `${id}: ${f}`).toBe(true)
      }
    }
  })

  it('leaves no file in public/art unnamed', () => {
    const named = new Set(
      ids.flatMap((id) =>
        manifest.art[id].files.map((f) => path.basename(f.src.replace(/\?.*$/, '')))
      )
    )
    for (const file of fs.readdirSync(path.join(PUBLIC, 'art')))
      expect(named.has(file), file).toBe(true)
  })
})
