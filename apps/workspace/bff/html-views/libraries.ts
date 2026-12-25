import workspacePackage from '../../package.json'
import catalogue from './view-libraries.json'

export interface ViewLibrary {
  package: string
  version: string
  files: Readonly<Record<string, string>>
}

export const VIEW_LIBRARIES_ROOT = catalogue.root
const isStaged = (entry: [string, string | undefined]): entry is [string, string] => entry[1] !== undefined

const pins: Readonly<Record<string, string>> = workspacePackage.dependencies

function pinnedVersion(name: string): string {
  const version = pins[name]
  if (!version) throw new Error(`package.json does not pin the view library ${name}`)
  return version
}

export const VIEW_LIBRARIES: readonly ViewLibrary[] = catalogue.libraries.map((library) => ({
  package: library.package,
  version: pinnedVersion(library.package),
  files: Object.fromEntries(Object.entries(library.files).filter(isStaged)),
}))

function library(name: string): ViewLibrary {
  const found = VIEW_LIBRARIES.find((entry) => entry.package === name)
  if (!found) throw new Error(`No view library ${name}`)
  return found
}

export function viewLibraryBase(name: string): string {
  const { version } = library(name)
  return `${VIEW_LIBRARIES_ROOT}/${name}@${version}/`
}

export function viewLibraryUrl(name: string, file: string): string {
  if (!(file in library(name).files)) throw new Error(`No view library file ${name}/${file}`)
  return `${viewLibraryBase(name)}${file}`
}

/** A saved view keeps the version it was drawn with, and only the newest one is staged. */
export const olderViewLibraries = (): { source: string; destination: string }[] =>
  VIEW_LIBRARIES.map(({ package: name }) => ({
    source: `${VIEW_LIBRARIES_ROOT}/${name}@:version/:path*`,
    destination: `${viewLibraryBase(name)}:path*`,
  }))

export interface ViewFont {
  family: string
  weight: string
  url: string
}

export const VIEW_FONTS: readonly ViewFont[] = catalogue.fonts.map((font) => ({
  family: font.family,
  weight: font.weight,
  url: `${VIEW_LIBRARIES_ROOT}/fonts/${font.sha256}/${font.source.slice(font.source.lastIndexOf('/') + 1)}`,
}))
