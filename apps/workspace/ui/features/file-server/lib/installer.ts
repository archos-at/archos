import { FILE_SERVER_PLATFORMS, type FileServerInstaller, type FileServerPlatform } from '@/lib/file-server/wire'

/** What a person calls their server. A NAS runs the program for Linux. */
export const SERVER_KINDS = [...FILE_SERVER_PLATFORMS, 'nas'] as const
export type ServerKind = (typeof SERVER_KINDS)[number]
export const isServerKind = (value: string): value is ServerKind => SERVER_KINDS.some((kind) => kind === value)

const systemOf = (kind: ServerKind): FileServerPlatform => (kind === 'nas' ? 'linux' : kind)

export const installerFor = (kind: ServerKind, installers: readonly FileServerInstaller[]): FileServerInstaller | null =>
  installers.find(({ system }) => system === systemOf(kind)) ?? null

const SHA256_CHECK: Readonly<Record<Exclude<ServerKind, 'windows'>, string>> = { macos: 'shasum -a 256 -c -', linux: 'sha256sum -c -', nas: 'sha256sum -c -' }

/** The one line an administrator pastes on the server itself. It starts the script only when it is the one ARCHOS names. */
export function installLine(kind: ServerKind, { script }: FileServerInstaller): string | null {
  if (!script) return null
  const { url, sha256 } = script
  const file = new URL(url).pathname.split('/').at(-1)
  if (kind === 'windows') {
    return `iwr '${url}' -OutFile ${file}; if ((Get-FileHash ${file}).Hash -eq '${sha256}') { powershell -ExecutionPolicy Bypass -File .\\${file} }`
  }
  return `curl -fsSLO '${url}' && echo '${sha256}  ${file}' | ${SHA256_CHECK[kind]} && sudo sh ${file}`
}

/** Where a double click starts the setup. Elsewhere the line is the way. */
export const opensByDoubleClick = (kind: ServerKind): boolean => kind === 'windows' || kind === 'macos'

/** The machine the person sits at is the best first guess: many small offices sit at their server. */
export function kindOfThisMachine(userAgent: string): ServerKind {
  if (/Mac OS X|Macintosh/.test(userAgent) && !/iPhone|iPad/.test(userAgent)) return 'macos'
  return /Linux/.test(userAgent) && !/Android/.test(userAgent) ? 'linux' : 'windows'
}
