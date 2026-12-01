import { zipSync, strToU8 } from 'fflate'
import { describe, expect, test } from 'vitest'
import {
  base64ToBytes,
  buildTree,
  bytesToBase64,
  checkNewPath,
  draftFromServer,
  draftFromZip,
  isDirty,
  problemsByPath,
  savePayload,
  type DraftFile,
  type TreeNode,
} from './skill-folder'

function outline(nodes: TreeNode[]): unknown[] {
  return nodes.map((node) => (node.type === 'file' ? node.name : { [node.name]: outline(node.children) }))
}

describe('buildTree', () => {
  test('puts SKILL.md first, files before folders, and scripts, references, assets in that order', () => {
    const tree = buildTree([
      'assets/logo.png',
      'references/b.md',
      'LICENSE.txt',
      'scripts/lib/util.mjs',
      'references/a.md',
      'SKILL.md',
      'scripts/run.mjs',
    ])
    expect(outline(tree)).toEqual([
      'SKILL.md',
      'LICENSE.txt',
      { scripts: ['run.mjs', { lib: ['util.mjs'] }] },
      { references: ['a.md', 'b.md'] },
      { assets: ['logo.png'] },
    ])
  })

  test('keeps a full path on every node, so a nested file is addressable', () => {
    const [folder] = buildTree(['scripts/lib/util.mjs'])
    expect(folder).toMatchObject({ type: 'folder', path: 'scripts' })
    const lib = folder?.type === 'folder' ? folder.children[0] : null
    expect(lib).toMatchObject({ path: 'scripts/lib' })
    expect(lib?.type === 'folder' ? lib.children[0] : null).toMatchObject({ type: 'file', path: 'scripts/lib/util.mjs' })
  })
})

describe('savePayload', () => {
  test('sends every file with the revision, text as text and binary as base64, SKILL.md first', () => {
    const files: DraftFile[] = [
      { path: 'references/a.md', kind: 'text', text: '# A' },
      { path: 'assets/logo.png', kind: 'binary', base64: 'AAEC', size: 3 },
      { path: 'SKILL.md', kind: 'text', text: '---\nname: x\n---\nbody' },
    ]
    expect(savePayload('rev-1', files)).toEqual({
      revision: 'rev-1',
      files: [
        { path: 'SKILL.md', text: '---\nname: x\n---\nbody' },
        { path: 'assets/logo.png', base64: 'AAEC' },
        { path: 'references/a.md', text: '# A' },
      ],
    })
  })
})

describe('draftFromServer and isDirty', () => {
  const server = [
    { path: 'scripts/run.mjs', size: 1, sha256: 'a', isText: true, text: 'x' },
    { path: 'SKILL.md', size: 1, sha256: 'b', isText: true, text: 'y' },
    { path: 'assets/a.bin', size: 2, sha256: 'c', isText: false, base64: 'AAE=' },
  ]

  test('reads text and binary files and orders SKILL.md first', () => {
    expect(draftFromServer(server).map((file) => [file.path, file.kind])).toEqual([
      ['SKILL.md', 'text'],
      ['assets/a.bin', 'binary'],
      ['scripts/run.mjs', 'text'],
    ])
  })

  test('is dirty after an edit, a rename or a removal, and clean when only the order differs', () => {
    const saved = draftFromServer(server)
    expect(isDirty(saved, [...saved].reverse())).toBe(false)
    expect(isDirty(saved, saved.map((file) => (file.path === 'SKILL.md' ? { ...file, text: 'z' } : file)))).toBe(true)
    expect(isDirty(saved, saved.map((file) => (file.path === 'scripts/run.mjs' ? { ...file, path: 'scripts/go.mjs' } : file)))).toBe(true)
    expect(isDirty(saved, saved.slice(1))).toBe(true)
  })
})

describe('draftFromZip', () => {
  test('strips the one top-level folder and the macOS junk, and tells text from binary', () => {
    const zip = zipSync({
      'fire-check/SKILL.md': strToU8('---\nname: fire-check\n---\nbody'),
      'fire-check/assets/logo.png': new Uint8Array([0, 159, 146, 150]),
      'fire-check/.DS_Store': strToU8('junk'),
      '__MACOSX/fire-check/._SKILL.md': strToU8('junk'),
    })
    expect(draftFromZip(zip).map((file) => [file.path, file.kind])).toEqual([
      ['SKILL.md', 'text'],
      ['assets/logo.png', 'binary'],
    ])
  })

  test('takes a zip with SKILL.md at its root as it is', () => {
    const zip = zipSync({ 'SKILL.md': strToU8('s'), 'references/a.md': strToU8('a') })
    expect(draftFromZip(zip).map(({ path }) => path)).toEqual(['SKILL.md', 'references/a.md'])
  })
})

describe('checkNewPath', () => {
  test('refuses what the validator refuses for any folder, and a path already taken in any case', () => {
    expect(checkNewPath('', [])).toBe('empty')
    expect(checkNewPath('/scripts/a.mjs', [])).toBe('absolute')
    expect(checkNewPath('scripts/../a', [])).toBe('dots')
    expect(checkNewPath('scripts/', [])).toBe('dots')
    expect(checkNewPath('scripts\\a', [])).toBe('backslash')
    expect(checkNewPath('References/A.md', ['references/a.md'])).toBe('taken')
    expect(checkNewPath('references/a.md', ['SKILL.md'])).toBeNull()
  })
})

test('problemsByPath groups the validator problems by file, the folder-wide ones under ""', () => {
  const grouped = problemsByPath([
    { path: 'SKILL.md', message: 'one' },
    { path: '', message: 'too big' },
    { path: 'SKILL.md', message: 'two' },
  ])
  expect(grouped.get('SKILL.md')).toEqual(['one', 'two'])
  expect(grouped.get('')).toEqual(['too big'])
})

test('base64 round-trips bytes', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255])
  expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
})
