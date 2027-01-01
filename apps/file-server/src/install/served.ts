import { readIfThere } from '../config/private-file.ts'
import { Problem } from '../config/problem.ts'
import type { Places } from './places.ts'

/** The data folder an installed service was set up for, as its unit or its daemon names it. Null when there is none, and on Windows, where a task is no file. */
export function servedFolder({ service }: Pick<Places, 'service'>, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === 'win32') return null
  const written = readIfThere(service)
  if (written === null) return null
  if (platform === 'darwin') return /<key>FILE_SERVER_DATA<\/key><string>([^<]*)</.exec(written)?.[1]?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? null
  return /^Environment="FILE_SERVER_DATA=(.*)"$/m.exec(written)?.[1]?.replace(/%%/g, '%').replace(/\\([\\"])/g, '$1') ?? null
}

export const servesHere = (places: Pick<Places, 'service' | 'dataFolder'>): boolean => servedFolder(places) === places.dataFolder

export function refuseAnother(places: Pick<Places, 'service' | 'dataFolder'>): void {
  const served = servedFolder(places)
  if (served !== null && served !== places.dataFolder) throw new Problem('another_service', { served, asked: places.dataFolder })
}
