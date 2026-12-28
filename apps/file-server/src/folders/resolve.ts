import fs from 'node:fs'
import path from 'node:path'
import { ToolError } from '../tools/errors.ts'
import { type Identity, identityOf, readDirectoryInPlace, inDirectory, statInPlace } from './anchored.ts'
import { foldName, isSystemFile, isSystemFolder, segmentsOf, spellingKey } from './names.ts'
import { liesInside, namesOneFile } from './path-rules.ts'

const CLOSED = new Set(['EACCES', 'EPERM'])
const MISSING = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EINVAL'])
const codeOf = (error: unknown): string => String((error as NodeJS.ErrnoException).code ?? '')

/** A place on the disk that was proven to lie where it may. */
export interface Place {
  real: string
  /** Relative to the folder, with forward slashes, as the disk spells it. Empty for the folder itself. */
  shown: string
  directory: boolean
  identity: Identity
}

export const forwardSlashes = (written: string): string => (path.sep === '\\' ? written.replace(/\\/g, '/') : written)
export const joinShown = (parent: string, name: string): string => (parent === '' ? name : `${parent}/${name}`)

export function rootOf(shared: { name: string; path: string }): string {
  let real: string
  try {
    real = fs.realpathSync.native(shared.path)
    if (fs.statSync(real).isDirectory()) return real
  } catch (error) {
    throw new ToolError('unreachable', `The shared folder “${shared.name}” cannot be read now: ${codeOf(error) || 'no answer'}. A disk or a network drive may be away; ask the office.`)
  }
  throw new ToolError('unreachable', `The shared folder “${shared.name}” is no folder any more.`)
}

function closest(directory: string, wanted: string): string | null {
  const names = inDirectory(directory, readDirectoryInPlace).map(({ name }) => name)
  for (const key of [(name: string) => name.normalize('NFC').replace(/\p{Zs}/gu, ' '), foldName, spellingKey]) {
    const alike = names.filter((name) => key(name) === key(wanted))
    if (alike.length === 1) return alike[0] as string
    if (alike.length > 1) throw new ToolError('not_found', `“${wanted}” can mean ${alike.slice(0, 5).map((name) => `“${name}”`).join(' or ')}. Write the name exactly as a listing shows it.`)
  }
  return null
}

function onDisk(candidate: string): string {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return candidate
  const real = fs.realpathSync.native(candidate)
  return path.dirname(real) === path.dirname(candidate) ? real : candidate
}

interface Found {
  at: string
  link: boolean
}

function entryNamed(directory: string, wanted: string): Found | null {
  const written = path.join(directory, wanted)
  if (!namesOneFile(written)) return null
  let candidate: string | null = written
  let stats = fs.lstatSync(written, { throwIfNoEntry: false })
  if (!stats) {
    const spelled = closest(directory, wanted)
    candidate = spelled === null ? null : path.join(directory, spelled)
    stats = candidate === null ? undefined : fs.lstatSync(candidate, { throwIfNoEntry: false })
  }
  if (candidate === null || !stats) return null
  return stats.isSymbolicLink() ? { at: candidate, link: true } : { at: onDisk(candidate), link: false }
}

const missing = (wanted: string, within: string): ToolError => new ToolError('not_found', `There is no “${wanted}” in “${within}”.`)
const leaves = (wanted: string, within: string): ToolError => new ToolError('refused', `“${wanted}” leads out of “${within}”.`)

/** The folder a call may look in. No part of it may be a link: a link there would lead a call into another project. */
export function openFolder(root: string, below: string, asked: string): Place {
  const segments = segmentsOf(below)
  if (segments === null) throw leaves(asked, asked)
  let real = root
  for (const segment of segments) {
    const found = named(real, segment, asked)
    if (!found || isSystemFolder(path.basename(found.at))) throw new ToolError('not_found', `There is no folder “${asked}” on this server.`)
    if (found.link) throw new ToolError('refused', `“${asked}” is a link to another place. Name the folder it leads to.`)
    real = found.at
  }
  const stats = proven(real, asked)
  if (!stats.isDirectory()) throw new ToolError('not_found', `“${asked}” is a file, not a folder.`)
  return { real, shown: '', directory: true, identity: identityOf(stats) }
}

function named(directory: string, segment: string, asked: string): Found | null {
  try {
    return entryNamed(directory, segment)
  } catch (error) {
    if (error instanceof ToolError) throw error
    if (MISSING.has(codeOf(error))) return null
    if (CLOSED.has(codeOf(error))) throw new ToolError('refused', `The office’s server may not open “${asked}”.`)
    throw new ToolError('unreachable', `“${asked}” cannot be read now: ${codeOf(error)}.`)
  }
}

function proven(real: string, asked: string): fs.Stats {
  try {
    return statInPlace(real)
  } catch (error) {
    if (codeOf(error) === 'ECHANGED') throw leaves(asked, asked)
    if (MISSING.has(codeOf(error))) throw new ToolError('not_found', `There is no “${asked}”.`)
    if (CLOSED.has(codeOf(error))) throw new ToolError('refused', `The office’s server may not open “${asked}”.`)
    throw new ToolError('unreachable', `“${asked}” cannot be read now: ${codeOf(error)}.`)
  }
}

/** Where a link leads, if that lies in the folder. */
export function linkTarget(link: string, folder: string): string | null {
  const real = fs.realpathSync.native(link)
  return liesInside(real, folder) && namesOneFile(real) ? real : null
}

/** A path relative to `folder`: links are followed, and what they lead to must lie in `folder`. */
export function openPlace(folder: string, folderName: string, written: string): Place {
  const segments = segmentsOf(written)
  if (segments === null) throw leaves(written, folderName)
  let real = folder
  let shown = ''
  for (const [index, segment] of segments.entries()) {
    const found = named(real, segment, written)
    if (!found) throw missing(written, folderName)
    const name = path.basename(found.at)
    if (isSystemFolder(name) || (index === segments.length - 1 && isSystemFile(name))) throw missing(written, folderName)
    shown = joinShown(shown, name)
    if (!found.link) {
      real = found.at
      continue
    }
    let target: string | null
    try {
      target = linkTarget(found.at, folder)
    } catch {
      throw missing(written, folderName)
    }
    if (target === null) throw leaves(written, folderName)
    real = target
  }
  const stats = proven(real, written)
  if (stats.isSymbolicLink()) throw leaves(written, folderName)
  if (!stats.isDirectory() && !stats.isFile()) throw missing(written, folderName)
  return { real, shown, directory: stats.isDirectory(), identity: identityOf(stats) }
}
