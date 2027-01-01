import { SERVER_MOUNT, type FileServerPlatform } from './wire'

export const spelled = (path: string): string => path.normalize('NFC')
export const folded = (path: string): string => spelled(path).toLowerCase()

export const lastNameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const parentOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const joined = (...parts: readonly string[]): string => parts.filter(Boolean).join('/')

/** The steps of a path, or null for one that climbs out of where it starts. Only on Windows is a backslash a step; elsewhere it belongs to a name. */
export function stepsOf(path: string, platform?: FileServerPlatform): string[] | null {
  const written = platform === 'windows' ? path.replaceAll('\\', '/') : path
  const steps = written.split('/').filter((step) => step !== '' && step !== '.')
  return steps.includes('..') ? null : steps
}

export function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name
  for (let number = 2; taken.has(folded(free)); number += 1) free = `${name} (${number})`
  return free
}

export const mountPath = (name: string, below = ''): string => `${SERVER_MOUNT}${joined(name, below)}`

export interface MountPlace<Mounted> {
  mounted: Mounted
  /** The way below the linked folder, empty for the folder itself. */
  below: string
}

/** Where `/server/<name>/…` leads. `root` is the mount itself, null a name nothing is linked under or a path that climbs out. */
export function placeOf<Mounted extends { name: string; server: { platform: FileServerPlatform } }>(path: string, mounted: readonly Mounted[]): MountPlace<Mounted> | 'root' | null {
  const written = stepsOf(path)
  if (written === null || written[0] !== 'server') return null
  if (written.length === 1) return 'root'
  const led = mounted.map((one) => {
    const [, name, ...below] = stepsOf(path, one.server.platform) ?? []
    return { name: name ?? '', place: { mounted: one, below: below.join('/') } }
  })
  const found = led.find(({ name, place }) => spelled(place.mounted.name) === spelled(name)) ?? led.find(({ name, place }) => folded(place.mounted.name) === folded(name))
  return found?.place ?? null
}
