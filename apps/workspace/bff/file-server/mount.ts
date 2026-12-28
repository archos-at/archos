import { SERVER_MOUNT } from './wire'

/** A name or path as it is compared: one spelling of its accents. */
export const spelled = (path: string): string => path.normalize('NFC')
export const folded = (path: string): string => spelled(path).toLowerCase()

export const lastNameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const parentOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const joined = (...parts: readonly string[]): string => parts.filter(Boolean).join('/')

/** The steps of a path, or null for one that climbs out of where it starts. */
export function stepsOf(path: string): string[] | null {
  const steps = path.replaceAll('\\', '/').split('/').filter((step) => step !== '' && step !== '.')
  return steps.includes('..') ? null : steps
}

/** Every linked folder under its own last name; two alike get ` (2)`. The order decides who keeps the plain name. */
export function mountNames(folders: readonly string[]): string[] {
  const taken = new Set<string>()
  return folders.map((folder) => {
    const plain = lastNameOf(folder)
    let name = plain
    for (let number = 2; taken.has(folded(name)); number += 1) name = `${plain} (${number})`
    taken.add(folded(name))
    return name
  })
}

export const mountPath = (name: string, below = ''): string => `${SERVER_MOUNT}${joined(name, below)}`

export interface MountPlace<Mounted> {
  mounted: Mounted
  /** The way below the linked folder, empty for the folder itself. */
  below: string
}

/** Where `/server/<name>/…` leads. `root` is the mount itself, null a name nothing is linked under or a path that climbs out. */
export function placeOf<Mounted extends { name: string }>(path: string, mounted: readonly Mounted[]): MountPlace<Mounted> | 'root' | null {
  const steps = stepsOf(path)
  if (steps === null || steps[0] !== 'server') return null
  const [, name, ...below] = steps
  if (name === undefined) return 'root'
  const found = mounted.find((one) => spelled(one.name) === spelled(name)) ?? mounted.find((one) => folded(one.name) === folded(name))
  return found ? { mounted: found, below: below.join('/') } : null
}
