// @vitest-environment node
// @disk-inputs: app/**, ui/**
import { posix } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importsOf, lineOf, nodesOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const DIALOG_USERS: Record<string, string> = {
  'ui/features/layout/components/InputArea.tsx':
    'a file attached to this chat, shown read-only over the composer: it is on no shelf, and the chat it belongs to is already open',
  'ui/features/layout/components/FileSourcesTab.tsx':
    'the attachments of this chat in its manage dialog: the same session files, shown over that dialog',
}

const VIEW_HOSTS = [
  'ui/features/documents/components/file-preview-host.tsx',
  'ui/features/documents/components/file-preview-dialog.tsx',
]

const SHELF_WORKSPACES = [
  'ProjectFileWorkspace',
  'OfficeShelfWorkspace',
  'OfficeShelfWithNorms',
  'PersonalShelfWorkspace',
  'BaseKnowledgeWorkspace',
]

const DIALOG = 'FilePreviewDialog'
const VIEW = 'DocumentView'
const HOST = 'FilePreviewBridge'

const ROUTES = 'app/app/'

const sources = sourcesNaming([DIALOG, VIEW, HOST, ...SHELF_WORKSPACES], process.cwd(), ['app', 'ui'])
const product = sources.filter((path) => !path.startsWith('app/dev/'))
const parsed = new Map(product.map((path) => [path, parseSource(path)]))

const jsxTags = (source: ts.SourceFile): string[] =>
  [
    ...nodesOf(source, ts.isJsxOpeningElement),
    ...nodesOf(source, ts.isJsxSelfClosingElement),
  ].map((element) => element.tagName.getText(source))

const tagSites = (tag: string): string[] =>
  [...parsed].flatMap(([path, source]) => (jsxTags(source).includes(tag) ? [path] : []))

function hostingLayout(route: string): string | null {
  for (let dir = posix.dirname(route); dir.length >= ROUTES.length - 1; dir = posix.dirname(dir)) {
    const layout = `${dir}/layout.tsx`
    const source = parsed.get(layout)
    if (source && jsxTags(source).includes(HOST)) return layout
  }
  return null
}

describe('a stored document opens in the one view, wherever it is listed', () => {
  it('only the listed places open the dialog, each for a reason', () => {
    const users = [...parsed].flatMap(([path, source]) =>
      importsOf(source)
        .filter((edge) => edge.names.includes(DIALOG))
        .map((edge) => ({ path, line: lineOf(edge.node) })),
    )
    const unlisted = users.filter(({ path }) => !(path in DIALOG_USERS)).map(({ path, line }) => `${path}:${line}`)
    expect(
      unlisted,
      'A stored document opens through the preview store (useFilePreviewStore.reveal) and FilePreviewHost, as a project file does. ' +
        'Only a file that is on no shelf may open in FilePreviewDialog; list it in DIALOG_USERS with why.',
    ).toEqual([])
    const stale = Object.keys(DIALOG_USERS).filter((path) => !users.some((user) => user.path === path))
    expect(stale, 'This place no longer opens the dialog: remove it from DIALOG_USERS.').toEqual([])
  })

  it('only the host and the dialog render the document view', () => {
    const renderers = [...parsed].flatMap(([path, source]) => (jsxTags(source).includes(VIEW) ? [path] : []))
    expect(renderers.sort()).toEqual([...VIEW_HOSTS].sort())
  })

  it.each(SHELF_WORKSPACES)('every page that lists files with %s sits under a layout that hosts the view', (workspace) => {
    const routes = tagSites(workspace).filter((path) => path.startsWith(ROUTES))
    expect(routes, `${workspace} is rendered by no page under ${ROUTES}`).not.toEqual([])
    const unhosted = routes.filter((route) => hostingLayout(route) === null)
    expect(
      unhosted,
      `Render <FilePreviewBridge> in a layout.tsx above this page, as app/app/(shell)/office-shelf/layout.tsx does, so its files open in the one view.`,
    ).toEqual([])
  })
})
