// @disk-inputs: bff/**, i18n.d.ts, i18n.js, i18n.jsx, i18n.ts, i18n.tsx, i18n/**, package.json, shared/**, shared/brand/**, tsconfig.json, ui/**
/**
 * @vitest-environment node
 */

import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importsOf, parseSource, ts } from '@/test-utils/source-ast'

/** Every module and package the file pulls in before it can run: `import()` and type imports are left out. */
function loadedWith(entry: string): Set<string> {
  const root = process.cwd()
  const { config } = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root)
  const loaded = new Set([entry])
  for (const file of loaded) {
    if (!/\.tsx?$/.test(file)) continue
    for (const edge of importsOf(parseSource(file))) {
      if (edge.typeOnly || ts.isCallExpression(edge.node)) continue
      const found = ts.resolveModuleName(edge.specifier, join(root, file), options, ts.sys).resolvedModule
      loaded.add(found && !found.isExternalLibraryImport ? relative(root, found.resolvedFileName) : edge.specifier)
    }
  }
  return loaded
}

describe('what a page with a skills section has to load before it is interactive', () => {
  const loaded = loadedWith('ui/features/skills/components/skills-section.tsx')

  it('follows the section’s own imports', () => {
    expect(loaded).toContain('ui/features/skills/components/skill-detail.tsx')
  })

  it('leaves the skill editor and what it writes with until a skill is opened', () => {
    expect(loaded).not.toContain('ui/features/skills/components/skill-editor-dialog.tsx')
    expect(loaded).not.toContain('ui/features/skills/components/MarkdownEditor.tsx')
    expect(loaded).not.toContain('@uiw/react-md-editor')
    expect(loaded).not.toContain('react-markdown')
  })
})
