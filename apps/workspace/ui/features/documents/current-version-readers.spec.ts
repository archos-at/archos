// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { nodesOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const CURRENT_BYTES = new Set(['documentFileUrl', 'documentViewUrl'])

const IN_THE_VERSIONED_VIEW = 'inside DocumentView, which remounts on a new version of the same document (useShownVersion; a model view offers it instead)'

const READERS: Record<string, string> = {
  'ui/features/documents/components/document-view/document-view.tsx': IN_THE_VERSIONED_VIEW,
  'ui/features/documents/components/document-actions/use-document-actions.ts': 'fetches the file anew each time it is printed',
  'ui/features/documents/components/document-view/view-plan.tsx': IN_THE_VERSIONED_VIEW,
  'ui/features/documents/hooks/use-revision-view.ts': `${IN_THE_VERSIONED_VIEW} (its drawing review)`,
  'ui/features/similar-passages/lib/use-similar-passages.ts': 'a dialog stage, built afresh each time a passage opens',
  'ui/features/chat/components/source-preview/use-document-preview.tsx': 'a dialog that drops its source on close and reads it again on open',
  'ui/features/documents/pages/lib/cited-viewer.ts': 'a cited source beside the page: it drops its bytes on close and reads them again each time a citation opens',
  'ui/features/documents/components/revision-compare/lib/page-source.ts': 'opens the pages anew on every call',
  'ui/features/project-intake/components/profile/excerpt-loader.ts':
    'keeps four opened PDFs while the profile is shown; a profile quote cites an uploaded PDF, never a generated file',
}

function readersIn(path: string): boolean {
  return nodesOf(parseSource(path), ts.isIdentifier).some(
    (identifier) =>
      CURRENT_BYTES.has(identifier.text) &&
      !ts.isImportSpecifier(identifier.parent) &&
      !(ts.isVariableDeclaration(identifier.parent) && identifier.parent.name === identifier),
  )
}

describe("the readers of a document's current bytes (#2183)", () => {
  const readers = sourcesNaming([...CURRENT_BYTES])
    .filter((path) => path.startsWith('ui/') || path.startsWith('app/'))
    .filter(readersIn)

  it('each say how a view held open comes to show a new version, instead of the one it first loaded', () => {
    const unexplained = readers.filter((path) => !(path in READERS))
    expect(
      unexplained,
      'Show a document through DocumentView, or name here how this reader loads a new version (useShownVersion)',
    ).toEqual([])
  })

  it('names no reader that is gone', () => {
    expect(Object.keys(READERS).filter((path) => !readers.includes(path))).toEqual([])
  })
})
