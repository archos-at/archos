import { SERVER_MOUNT } from '@/lib/file-server/wire'

export const filesHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files`

export const serverPlaceHref = (projectId: string): string => `${filesHref(projectId)}/server`

export const askHref = (projectId: string, question: string): string => `/app/projects/${encodeURIComponent(projectId)}/chat?new=1&ask=${encodeURIComponent(question)}`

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

/** What an address names: a folder, or one file in it. */
export function placeOfAddress(projectId: string, pathname: string): ServerAddress {
  const base = `${serverPlaceHref(projectId)}/`
  const steps = pathname.startsWith(base) ? pathSteps(pathname.slice(base.length)).map(decoded) : []
  const file = steps.length > 1 && NAMES_A_FILE.test(steps[steps.length - 1]) ? SERVER_MOUNT + steps.join('/') : null
  return { folder: SERVER_MOUNT + (file ? steps.slice(0, -1) : steps).join('/'), file }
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
