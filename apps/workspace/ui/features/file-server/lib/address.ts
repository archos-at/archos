import { SERVER_MOUNT } from '@/lib/file-server/wire'

export const FILE_SERVER_SETTINGS = '/app/organization/file-server'

export const SERVER_FILES_LOG = '/app/organization/download-log?source=server'

export const filesHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files`

export const filesFolderHref = (projectId: string, folderId: string): string => `${filesHref(projectId)}?folder=${encodeURIComponent(folderId)}`

export const serverPlaceHref = (projectId: string): string => `${filesHref(projectId)}/server`

export const pathSteps = (path: string): string[] => path.split('/').filter(Boolean)

export const lastStep = (path: string): string => pathSteps(path).at(-1) ?? path

export const stepsBelowMount = (path: string): string[] => pathSteps(path.startsWith(SERVER_MOUNT) ? path.slice(SERVER_MOUNT.length) : '')

const decoded = (step: string): string => {
  try {
    return decodeURIComponent(step)
  } catch {
    return step
  }
}

const NAMES_A_FILE = /[^.]\.(pdf|png|jpe?g|webp|tiff?|heic|dwg|dxf|dwf|ifc|rvt|pln|skp|3dm|docx?|xlsx?|pptx?|od[tsp]|rtf|txt|csv|md|eml|msg|html?)$/i

export interface ServerAddress {
  folder: string
  file: string | null
}

export function placeOfAddress(projectId: string, pathname: string): ServerAddress {
  const base = `${serverPlaceHref(projectId)}/`
  const steps = pathname.startsWith(base) ? pathSteps(pathname.slice(base.length)).map(decoded) : []
  const file = steps.length > 1 && NAMES_A_FILE.test(steps[steps.length - 1]) ? SERVER_MOUNT + steps.join('/') : null
  return { folder: SERVER_MOUNT + (file ? steps.slice(0, -1) : steps).join('/'), file }
}

const PROJECT_SERVER = /^\/app\/projects\/([^/]+)\/files\/server\//

export interface LinkedServerFile {
  projectId: string
  path: string
  pointed: URLSearchParams
}

/** The file of the office's server an in-app link names, with what it says about the place in it; null for a folder and for any other link. */
export function serverFileIn(href: string): LinkedServerFile | null {
  const { pathname, searchParams } = new URL(href, 'http://in-app.invalid')
  const project = PROJECT_SERVER.exec(pathname)?.[1]
  if (!project) return null
  const projectId = decoded(project)
  const { file } = placeOfAddress(projectId, pathname)
  return file === null ? null : { projectId, path: file, pointed: searchParams }
}

/** The linked folder and every folder on the way to this one, without itself. */
export function placesAbove(path: string): string[] {
  const steps = stepsBelowMount(path)
  return steps.slice(1).map((_, at) => SERVER_MOUNT + steps.slice(0, at + 1).join('/'))
}

export const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))

/** Where a found file lies below the folder that was searched, without its own name. */
export function wayTo(path: string, below: string): string {
  const way = path.startsWith(`${below}/`) ? path.slice(below.length + 1) : path
  return pathSteps(way).slice(0, -1).join(' / ')
}
