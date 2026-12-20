import { unzipSync } from 'fflate'
import type {
  PlatformSkillFile,
  PlatformSkillFileInput,
  PlatformSkillFolderProblem,
} from '@/adapters/api/skills-client'

export const SKILL_MD = 'SKILL.md'
export const SKILL_FOLDERS = ['scripts', 'references', 'assets'] as const

export type DraftFile =
  | { path: string; kind: 'text'; text: string }
  | { path: string; kind: 'binary'; base64: string; size: number }

export type TreeFolder = { type: 'folder'; name: string; path: string; children: TreeNode[] }
export type TreeFile = { type: 'file'; name: string; path: string }
export type TreeNode = TreeFolder | TreeFile

const ZIP_JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$)/

export function starterBody(name: string): string {
  return `# ${name}\n\nDescribe, step by step, how the agent works when this skill applies.`
}

function rank(node: TreeNode): number {
  if (node.type === 'file') return node.path === SKILL_MD ? 0 : 1
  const known = (SKILL_FOLDERS as readonly string[]).indexOf(node.path)
  return known === -1 ? 2 + SKILL_FOLDERS.length : 2 + known
}

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  nodes.sort((left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name))
  for (const node of nodes) if (node.type === 'folder') sortNodes(node.children)
  return nodes
}

export function buildTree(paths: readonly string[]): TreeNode[] {
  const root: TreeNode[] = []
  for (const path of paths) {
    const segments = path.split('/')
    let level = root
    segments.forEach((segment, index) => {
      const at = segments.slice(0, index + 1).join('/')
      if (index === segments.length - 1) {
        level.push({ type: 'file', name: segment, path: at })
        return
      }
      let folder = level.find((node): node is TreeFolder => node.type === 'folder' && node.name === segment)
      if (!folder) {
        folder = { type: 'folder', name: segment, path: at, children: [] }
        level.push(folder)
      }
      level = folder.children
    })
  }
  return sortNodes(root)
}

export function sortFiles(files: readonly DraftFile[]): DraftFile[] {
  return [...files].sort((left, right) =>
    left.path === SKILL_MD ? -1 : right.path === SKILL_MD ? 1 : left.path.localeCompare(right.path),
  )
}

export function draftFromServer(files: readonly PlatformSkillFile[]): DraftFile[] {
  return sortFiles(
    files.map((file) =>
      file.text !== undefined
        ? { path: file.path, kind: 'text', text: file.text }
        : { path: file.path, kind: 'binary', base64: file.base64 ?? '', size: file.size },
    ),
  )
}

export function savePayload(
  revision: string,
  files: readonly DraftFile[],
): { revision: string; files: PlatformSkillFileInput[] } {
  return {
    revision,
    files: sortFiles(files).map((file) =>
      file.kind === 'text' ? { path: file.path, text: file.text } : { path: file.path, base64: file.base64 },
    ),
  }
}

function fingerprint(files: readonly DraftFile[]): string {
  return JSON.stringify(savePayload('', files).files)
}

export function isDirty(saved: readonly DraftFile[], draft: readonly DraftFile[]): boolean {
  return fingerprint(saved) !== fingerprint(draft)
}

export function problemsByPath(problems: readonly PlatformSkillFolderProblem[]): Map<string, string[]> {
  const byPath = new Map<string, string[]>()
  for (const { path, message } of problems) byPath.set(path, [...(byPath.get(path) ?? []), message])
  return byPath
}

export type PathCheck = 'empty' | 'absolute' | 'dots' | 'backslash' | 'taken' | null

export function checkNewPath(path: string, taken: readonly string[]): PathCheck {
  if (!path.trim()) return 'empty'
  if (path.startsWith('/')) return 'absolute'
  if (path.includes('\\')) return 'backslash'
  if (path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) return 'dots'
  if (taken.some((other) => other.toLowerCase() === path.toLowerCase())) return 'taken'
  return null
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function decodeText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

export function draftFileFromBytes(path: string, bytes: Uint8Array): DraftFile {
  const text = decodeText(bytes)
  return text !== null
    ? { path, kind: 'text', text }
    : { path, kind: 'binary', base64: bytesToBase64(bytes), size: bytes.byteLength }
}

export function draftFromZip(zip: Uint8Array): DraftFile[] {
  const entries = Object.entries(
    unzipSync(zip, { filter: (file) => !file.name.endsWith('/') && !ZIP_JUNK.test(file.name) }),
  )
  const tops = new Set(entries.map(([path]) => path.split('/')[0]))
  const nested = entries.length > 0 && entries.every(([path]) => path.includes('/'))
  const strip = nested && tops.size === 1 ? `${[...tops][0]}/` : ''
  return sortFiles(entries.map(([path, bytes]) => draftFileFromBytes(path.slice(strip.length), bytes)))
}

export async function readFileBytes(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`
  return `${(size / 1024 / 1024).toFixed(1)} MiB`
}
