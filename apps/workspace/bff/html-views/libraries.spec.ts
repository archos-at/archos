// @vitest-environment node
import { describe, expect, it } from 'vitest'
import catalogue from './view-libraries.json'
import { olderViewLibraries, VIEW_FONTS, VIEW_LIBRARIES, viewLibraryBase, viewLibraryUrl } from './libraries'

describe('the libraries a view may load from our host', () => {
  it('stays on the major version the guide teaches, so a new one is read by a person', () => {
    for (const { package: name, major } of catalogue.libraries) {
      const { version } = VIEW_LIBRARIES.find((library) => library.package === name)!
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/)
      expect(Number(version.split('.')[0]), name).toBe(major)
    }
  })

  it('answers a path with another version from the one that is staged', () => {
    expect(olderViewLibraries()).toContainEqual({
      source: '/view-libs/lucide@:version/:path*',
      destination: `${viewLibraryBase('lucide')}:path*`,
    })
    expect(olderViewLibraries()).toHaveLength(VIEW_LIBRARIES.length)
  })

  it('puts each file under its package and version', () => {
    expect(viewLibraryUrl('chart.js', 'chart.umd.min.js')).toMatch(/^\/view-libs\/chart\.js@\d+\.\d+\.\d+\/chart\.umd\.min\.js$/)
    expect(() => viewLibraryUrl('chart.js', 'chart.js')).toThrow(/No view library/)
    expect(() => viewLibraryUrl('jquery', 'jquery.js')).toThrow(/No view library/)
    expect(viewLibraryUrl('lucide', 'lucide.min.js')).toBe(`${viewLibraryBase('lucide')}lucide.min.js`)
    expect(viewLibraryUrl('three', 'addons/controls/OrbitControls.js')).toBe(
      `${viewLibraryBase('three')}addons/controls/OrbitControls.js`
    )
  })

  it('puts each font under the hash of its file, so the immutable cache never serves an old face', () => {
    for (const font of VIEW_FONTS) expect(font.url).toMatch(/^\/view-libs\/fonts\/[0-9a-f]{12}\/[\w-]+\.woff2$/)
  })
})
