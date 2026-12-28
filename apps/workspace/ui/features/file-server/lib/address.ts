import { SERVER_MOUNT } from '@/lib/file-server/wire'

export const filesHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files`

export const serverPlaceHref = (projectId: string): string => `${filesHref(projectId)}/server`

export const pathSteps = (path: string): string[] => path.split('/').filter(Boolean)

export const lastStep = (path: string): string => pathSteps(path).at(-1) ?? path

/** The page's address for a folder on the server: `/server/Lindengasse/Pläne` is `…/files/server/Lindengasse/Pl%C3%A4ne`. */
export const folderHref = (projectId: string, path: string): string =>
  [serverPlaceHref(projectId), ...stepsBelowMount(path).map(encodeURIComponent)].join('/')

export const stepsBelowMount = (path: string): string[] => pathSteps(path.startsWith(SERVER_MOUNT) ? path.slice(SERVER_MOUNT.length) : '')

const decoded = (step: string): string => {
  try {
    return decodeURIComponent(step)
  } catch {
    return step
  }
}

/** The folder an address names, or the mount itself, where the linked folders are. */
export function folderOfAddress(projectId: string, pathname: string): string {
  const base = `${serverPlaceHref(projectId)}/`
  return SERVER_MOUNT + (pathname.startsWith(base) ? pathSteps(pathname.slice(base.length)).map(decoded).join('/') : '')
}

/** The mount and every folder above this one, from the top down. */
export function placesAbove(path: string): string[] {
  const steps = stepsBelowMount(path)
  return steps.map((_, at) => SERVER_MOUNT + steps.slice(0, at).join('/'))
}

/** Where a found file lies below the folder that was searched, without its own name. */
export function wayTo(path: string, below: string): string {
  const way = path.startsWith(`${below}/`) ? path.slice(below.length + 1) : path
  return pathSteps(way).slice(0, -1).join(' / ')
}
