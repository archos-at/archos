// @disk-inputs: shared/document-design/**, shared/document-design/default/**, shared/typefaces/**, shared/typefaces/Archivo-Italic.ttf, shared/typefaces/Archivo-OFL.txt, shared/typefaces/Archivo-Regular.ttf, shared/typefaces/Archivo-Semibold.ttf, shared/typefaces/EBGaramond-Italic.ttf, shared/typefaces/EBGaramond-OFL.txt, shared/typefaces/EBGaramond-Regular.ttf, shared/typefaces/EBGaramond-Semibold.ttf, shared/typefaces/IBMPlexSans-Italic.ttf, shared/typefaces/IBMPlexSans-OFL.txt, shared/typefaces/IBMPlexSans-Regular.ttf, shared/typefaces/IBMPlexSans-Semibold.ttf, shared/typefaces/SourceSerif4-Italic.ttf, shared/typefaces/SourceSerif4-OFL.txt, shared/typefaces/SourceSerif4-Regular.ttf, shared/typefaces/SourceSerif4-Semibold.ttf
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
    const completed = await withBundledTypefaces({ ...source, design: withFamily(source.design, family) }, source.design)
    expect(await compileDesignSystem(completed, 'organization', folder)).toMatchObject({ ok: true })
  })

  it('keeps the quiet weight a person gave the titles of a typeface that comes with the product', async () => {
    const { source } = await standardLook()
    const design = withFamily(source.design, 'Archivo') as { type: Record<string, { weight: number }> } & DesignJson
    design.type.heading.weight = 400
    const { design: completed } = await withBundledTypefaces({ ...source, design }, source.design)
    expect((completed.type as Record<string, { weight: number }>).heading.weight).toBe(400)
  })

  it('leaves a look alone that holds the files of the family it names', async () => {
    const { source } = await standardLook()
    const once = await withBundledTypefaces({ ...source, design: withFamily(source.design, 'Archivo') }, source.design)
    const twice = await withBundledTypefaces(once, once.design)
    expect(twice).toEqual(once)
    expect(await withBundledTypefaces(source, source.design)).toEqual(source)
  })

  it('never puts the bundled face over a file of another family somebody gave the slot', async () => {
    const { folder, source } = await standardLook()
    const saved = await withBundledTypefaces({ ...source, design: withFamily(source.design, 'Archivo') }, source.design)
    const own = 'fonts/Own.ttf'
    const files = new Map([...saved.files, [own, source.files.get('fonts/GeneralSans-Semibold.ttf')!] as const])
    const design = structuredClone(saved.design) as { type: Record<string, { files: Record<string, string> }> } & DesignJson
    design.type.heading.files = { '600': own }
    const next = await withBundledTypefaces({ ...saved, design, files }, saved.design)
    expect((next.design.type as typeof design.type).heading.files).toEqual({ '600': own })
    expect(await compileDesignSystem(next, 'organization', folder)).toMatchObject({
      ok: false,
      problems: expect.arrayContaining([expect.stringContaining('is the face "General Sans", not "Archivo"')]),
    })
  })
})
