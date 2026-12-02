import { describe, expect, it } from 'vitest'
import workspacePackage from '../../package.json'
import { VIEW_LIBRARIES, viewLibraryBase, viewLibraryUrl } from './libraries'

describe('the libraries a view may load from our host', () => {
  it('names exactly the version package.json pins, so the staged directory and the URL agree', () => {
    const dependencies: Record<string, string> = workspacePackage.dependencies
    for (const library of VIEW_LIBRARIES) expect(dependencies[library.package], library.package).toBe(library.version)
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
})
