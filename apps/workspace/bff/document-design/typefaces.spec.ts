// @disk-inputs: shared/document-design/**, shared/typefaces/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { TYPEFACES } from '@/shared/typefaces'
import { compileDesignSystem, DESIGN_FILE, README_FILE, isSourcePath, type DesignJson } from './compile'
import { platformDesignSystem } from './resolve'
import { withBundledTypefaces } from './typefaces'

async function standardLook() {
  const folder = await platformDesignSystem()
  const text = (path: string) => Buffer.from(folder.files.get(path)!).toString('utf8')
  return {
    folder,
    source: {
      design: JSON.parse(text(DESIGN_FILE)) as DesignJson,
      readme: text(README_FILE),
      files: new Map([...folder.files].filter(([path]) => isSourcePath(path))),
    },
  }
}

const withFamily = (design: DesignJson, family: string): DesignJson => {
  const next = structuredClone(design) as { type: Record<string, { family: string }> } & DesignJson
  next.type.heading.family = family
  next.type.body.family = family
  return next
}

describe('withBundledTypefaces', () => {
  it.each(TYPEFACES.map(({ family }) => family))('compiles a look that names %s and nothing else', async (family) => {
    const { folder, source } = await standardLook()
    const completed = await withBundledTypefaces({ ...source, design: withFamily(source.design, family) })
    expect(compileDesignSystem(completed, 'organization', folder)).toMatchObject({ ok: true })
  })

  it('leaves a look alone that holds the files of the family it names', async () => {
    const { source } = await standardLook()
    const once = await withBundledTypefaces({ ...source, design: withFamily(source.design, 'Archivo') })
    const twice = await withBundledTypefaces(once)
    expect(twice).toEqual(once)
    expect(await withBundledTypefaces(source)).toEqual(source)
  })
})
