// @disk-inputs: shared/document-design/**, shared/document-design/default/**
/**
 * @vitest-environment node
 */

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { compileDesignSystem, DESIGN_FILE, isSourcePath, logoPicture, type DesignJson, type DesignSource } from './compile'
import { platformDesignSystem } from './resolve'

const PATH = 'assets/7f3a-mark.svg'
const svg = (inside: string, box = '0 0 16 4') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inside}</svg>`)
const BAR = '<rect width="8" height="4" fill="#1f3f6b"/>'

async function lookWith(logo: Uint8Array, language: Record<string, string> | undefined = {}): Promise<DesignSource> {
  const folder = await platformDesignSystem()
  const design = JSON.parse(Buffer.from(folder.files.get(DESIGN_FILE)!).toString('utf8')) as DesignJson & { assets: Record<string, string> }
  design.assets.logo = PATH
  return {
    design: { ...design, ...(language ? { language } : {}) },
    readme: language ? '' : 'The office’s rules.',
    files: new Map([...[...folder.files].filter(([path]) => isSourcePath(path)), [PATH, logo]]),
  }
}

async function compiledLogo(source: DesignSource) {
  const outcome = await compileDesignSystem(source, 'organization', await platformDesignSystem())
  if (!outcome.ok) throw new Error(outcome.problems.join('\n'))
  const { files } = outcome.compiled
  return { png: files.get('build/logo.png'), language: JSON.parse(Buffer.from(files.get('build/language.json') ?? Buffer.from('null')).toString('utf8')) as { logo: { svg: string; png: string | null } } | null }
}

describe('the logo as a picture beside its SVG', () => {
  it('draws a vector logo sharp and see-through, wherever the design record says it is stored', async () => {
    const { png, language } = await compiledLogo(await lookWith(svg(BAR)))
    expect(language?.logo).toMatchObject({ svg: PATH, png: 'build/logo.png' })
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, info.channels]).toEqual([1200, 300, 4])
    const pixel = (x: number) => [...data.subarray(x * 4, x * 4 + 4)]
    expect([pixel(10), pixel(1190)[3]]).toEqual([[31, 63, 107, 255], 0])
  })

  it('draws a JPEG an SVG wraps', async () => {
    const jpeg = await sharp({ create: { width: 160, height: 40, channels: 3, background: '#7a1f1f' } }).jpeg().toBuffer()
    const wrapped = svg(`<image width="160" height="40" href="data:image/jpeg;base64,${jpeg.toString('base64')}"/>`, '0 0 160 40')
    const { png } = await compiledLogo(await lookWith(wrapped))
    const { data } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
    expect(Math.abs(data[0] - 0x7a)).toBeLessThan(6)
  })

  it('compiles without the picture when the logo cannot be drawn', async () => {
    const { png, language } = await compiledLogo(await lookWith(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0')))
    expect(png).toBeUndefined()
    expect(language?.logo).toMatchObject({ svg: PATH, png: null })
  })

  it('draws nothing for a look without choices', async () => {
    const source = await lookWith(svg(BAR))
    expect(await logoPicture({ ...source, design: { ...source.design, language: undefined } })).toBeNull()
  })
})
