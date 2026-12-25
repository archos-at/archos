import { deliveredFilename } from '../agent-namespace'
import { documentDisplayName, documentTitle } from '../display-name'
import { documentNameMatchKey } from '../name-match'
import { nextFreeDocumentName } from '../next-free-name'

export interface ZipFolder {
  id: string
  parentId: string | null
  name: string
}

export interface ZipDocument {
  id: string
  filename: string
  displayName: string | null
  folderId: string | null
  fileSize: number | null
  isPage: boolean
}

export interface ZipEntry {
  documentId: string
  path: string
  size: number
  isPage: boolean
}

export interface ZipLayout {
  entries: ZipEntry[]
  directories: string[]
}

export function zipSegment(raw: string): string {
  const flat = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[/\\]/g, '_').trim().slice(0, 200).trim()
  if (!flat) return '_'
  return /^\.+$/.test(flat) ? `_${flat}` : flat
}

export function folderChain(folderId: string | null, byId: ReadonlyMap<string, ZipFolder>): ZipFolder[] {
  const chain: ZipFolder[] = []
  const seen = new Set<string>()
  for (let at = folderId ? byId.get(folderId) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id)
    chain.unshift(at)
  }
  return chain
}

function commonPrefix(chains: readonly ZipFolder[][]): number {
  if (chains.length === 0) return 0
  const length = Math.min(...chains.map((chain) => chain.length))
  for (let index = 0; index < length; index += 1) {
    if (chains.some((chain) => chain[index].id !== chains[0][index].id)) return index
  }
  return length
}

const nameInArchive = ({ filename, displayName, isPage }: ZipDocument): string => {
  const named = { filename: deliveredFilename(filename), displayName }
  return isPage ? `${zipSegment(documentTitle(named))}.pdf` : zipSegment(documentDisplayName(named))
}

class Directory {
  private readonly taken = new Set<string>()
  claim(name: string): string {
    const key = documentNameMatchKey(name)
    const free = this.taken.has(key) ? nextFreeDocumentName(name, this.taken) : name
    this.taken.add(documentNameMatchKey(free))
    return free
  }
}

function layout(
  documents: readonly ZipDocument[],
  folders: ReadonlyMap<string, ZipFolder>,
  base: number,
  root: string | null,
  extraFolders: readonly ZipFolder[]
): ZipLayout {
  const directoryOf = new Map<string, Directory>()
  const pathOf = new Map<string, string>()
  const dir = (path: string): Directory => {
    let found = directoryOf.get(path)
    if (!found) directoryOf.set(path, (found = new Directory()))
    return found
  }
  const folderPath = (chain: readonly ZipFolder[]): string => {
    let path = root ?? ''
    for (const folder of chain.slice(base)) {
      const known = pathOf.get(folder.id)
      if (known !== undefined) {
        path = known
        continue
      }
      const name = dir(path).claim(zipSegment(folder.name))
      path = path ? `${path}/${name}` : name
      pathOf.set(folder.id, path)
    }
    return path
  }
  for (const folder of extraFolders) folderPath(folderChain(folder.id, folders))
  const entries = documents.map((document) => {
    const path = folderPath(folderChain(document.folderId, folders))
    const name = dir(path).claim(nameInArchive(document))
    return { documentId: document.id, path: path ? `${path}/${name}` : name, size: Math.max(0, document.fileSize ?? 0), isPage: document.isPage }
  })
  const directories = [...new Set([...(root ? [root] : []), ...pathOf.values()])].sort()
  return { entries, directories }
}

export function folderLayout(root: ZipFolder, subtree: readonly ZipFolder[], documents: readonly ZipDocument[], folders: ReadonlyMap<string, ZipFolder>): ZipLayout {
  const base = folderChain(root.id, folders).length
  return layout(documents, folders, base, zipSegment(root.name), subtree.filter((folder) => folder.id !== root.id))
}

export function selectionLayout(
  documents: readonly ZipDocument[],
  folders: ReadonlyMap<string, ZipFolder>,
  selectedFolders: readonly ZipFolder[] = []
): ZipLayout {
  const chains = [
    ...documents.map((document) => folderChain(document.folderId, folders)),
    ...selectedFolders.map((folder) => folderChain(folder.parentId, folders)),
  ]
  return layout(documents, folders, commonPrefix(chains), null, selectedFolders)
}

export function subtreeOf(rootId: string, folders: readonly ZipFolder[]): ZipFolder[] {
  const children = new Map<string | null, ZipFolder[]>()
  for (const folder of folders) children.set(folder.parentId, [...(children.get(folder.parentId) ?? []), folder])
  const found: ZipFolder[] = []
  const queue = folders.filter((folder) => folder.id === rootId)
  const seen = new Set<string>()
  while (queue.length > 0) {
    const folder = queue.shift() as ZipFolder
    if (seen.has(folder.id)) continue
    seen.add(folder.id)
    found.push(folder)
    queue.push(...(children.get(folder.id) ?? []))
  }
  return found
}
