import fs from 'node:fs'
import path from 'node:path'
import { ToolError } from '../tools/errors.ts'
import { type Identity, identityOf, readDirectoryInPlace, inDirectory, statInPlace } from './anchored.ts'
import { foldName, hider, type Hides, isSystemFile, isSystemFolder, segmentsOf, spellingKey } from './names.ts'
import { liesInside, namesOneFile } from './path-rules.ts'

export interface Scope {
  shared: { name: string; path: string; hidden: readonly string[] }
  below: string
  asked: string
}

const CLOSED = new Set(['EACCES', 'EPERM'])
const MISSING = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EINVAL'])
const codeOf = (error: unknown): string => String((error as NodeJS.ErrnoException).code ?? '')

export interface Place {
  real: string
  shown: string
  directory: boolean
  identity: Identity
}

export interface OpenFolder extends Place {
  hides: Hides
}

export const forwardSlashes = (written: string): string => (path.sep === '\\' ? written.replace(/\\/g, '/') : written)
export const joinShown = (parent: string, name: string): string => (parent === '' ? name : `${parent}/${name}`)

export function rootOf(shared: Pick<Scope['shared'], 'name' | 'path'>): string {
  let real: string
  try {
    real = fs.realpathSync.native(shared.path)
    if (fs.statSync(real).isDirectory()) return real
  } catch (error) {
    throw new ToolError('unreachable', `The shared folder “${shared.name}” cannot be read now: ${codeOf(error) || 'no answer'}. A disk or a network drive may be away; ask the office.`)
  }
  throw new ToolError('unreachable', `The shared folder “${shared.name}” is no folder any more.`)
}

const composed = (name: string): string => name.normalize('NFC')
const LOOSELY = [(name: string) => composed(name).replace(/\p{Zs}/gu, ' '), foldName, spellingKey]
/** `PROJEK~1`: a second name some disks give a file, which no listing shows. */
const SHORT_NAME = /~\d/

const isThere = (at: string): boolean => fs.lstatSync(at, { throwIfNoEntry: false }) !== undefined

function closest(directory: string, wanted: string, keys: readonly ((name: string) => string)[]): string | null {
  const names = inDirectory(directory, readDirectoryInPlace).map(({ name }) => name)
  for (const key of keys) {
    const alike = names.filter((name) => key(name) === key(wanted))
    if (alike.length === 1) return alike[0] as string
    if (alike.length > 1) throw new ToolError('not_found', `“${wanted}” can mean ${alike.slice(0, 5).map((name) => `“${name}”`).join(' or ')}. Write the name exactly as a listing shows it.`)
  }
  return null
}

function spelledOnDisk(directory: string, wanted: string, exactly: boolean): string | null {
  const written = [wanted, composed(wanted), wanted.normalize('NFD')].find((form) => isThere(path.join(directory, form)))
  if (written !== undefined && !SHORT_NAME.test(written)) return written
  if (!exactly) return closest(directory, wanted, LOOSELY)
  return closest(directory, wanted, written === undefined ? [composed] : [composed, (name) => composed(name).toLowerCase()])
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

function entryNamed(directory: string, wanted: string, exactly: boolean): Found | null {
  if (!namesOneFile(path.join(directory, wanted))) return null
  const spelled = spelledOnDisk(directory, wanted, exactly)
  if (spelled === null) return null
  const at = path.join(directory, spelled)
  const stats = fs.lstatSync(at, { throwIfNoEntry: false })
  if (!stats) return null
  return stats.isSymbolicLink() ? { at, link: true } : { at: onDisk(at), link: false }
}

const missing = (wanted: string, within: string): ToolError => new ToolError('not_found', `There is no “${wanted}” in “${within}”.`)
const leaves = (wanted: string, within: string): ToolError => new ToolError('refused', `“${wanted}” leads out of “${within}”.`)

/** The folder a call may look in, by its own name only: one that merely looks alike belongs to somebody else. No part of it may be a link: a link there would lead a call into another project. */
export function openFolder({ shared, below, asked }: Scope): OpenFolder {
  const segments = segmentsOf(below)
  if (segments === null) throw leaves(asked, asked)
  const hides = hider(shared.hidden)
  const absent = (): ToolError => new ToolError('not_found', `There is no folder “${asked}” on this server.`)
  if ([shared.name, ...segments].some(hides)) throw absent()
  let real = rootOf(shared)
  for (const segment of segments) {
    const found = named(real, segment, asked, true)
    const name = found && path.basename(found.at)
    if (!found || !name || isSystemFolder(name) || hides(name)) throw absent()
    if (found.link) throw new ToolError('refused', `“${asked}” is a link to another place. Name the folder it leads to.`)
    real = found.at
  }
  const stats = proven(real, asked)
  if (!stats.isDirectory()) throw new ToolError('not_found', `“${asked}” is a file, not a folder.`)
  return { real, shown: '', directory: true, identity: identityOf(stats), hides }
}

function named(directory: string, segment: string, asked: string, exactly: boolean): Found | null {
  try {
    return entryNamed(directory, segment, exactly)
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

type Ground = Pick<OpenFolder, 'real' | 'hides'>

/** Where a link leads, null when that is outside `folder`. One into a hidden folder leads nowhere, like one whose target is gone. */
export function linkTarget(link: string, folder: Ground): string | null {
  const real = fs.realpathSync.native(link)
  if (!liesInside(real, folder.real) || !namesOneFile(real)) return null
  if (path.relative(folder.real, real).split(path.sep).some(folder.hides)) throw new Error('leads nowhere')
  return real
}

export function openPlace(folder: Ground, folderName: string, written: string): Place {
  const segments = segmentsOf(written)
  if (segments === null) throw leaves(written, folderName)
  if (segments.some(folder.hides)) throw missing(written, folderName)
  let { real } = folder
  let shown = ''
  for (const [index, segment] of segments.entries()) {
    const found = named(real, segment, written, false)
    if (!found) throw missing(written, folderName)
    const name = path.basename(found.at)
    if (isSystemFolder(name) || folder.hides(name) || (index === segments.length - 1 && isSystemFile(name))) throw missing(written, folderName)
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
