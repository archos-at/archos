import { FILE_SERVER_PLATFORMS, type FileServerInstaller, type FileServerOffer, type FileServerPlatform } from '@/lib/file-server/wire'

/** What a person calls their server. A NAS runs the program in a container. */
export const SERVER_KINDS = [...FILE_SERVER_PLATFORMS, 'nas'] as const
export type ServerKind = (typeof SERVER_KINDS)[number]
export const isServerKind = (value: string): value is ServerKind => SERVER_KINDS.some((kind) => kind === value)

export const kindsOffered = ({ installers, containerImage }: FileServerOffer): ServerKind[] =>
  SERVER_KINDS.filter((kind) => (kind === 'nas' ? containerImage !== null : installers.some(({ system }) => system === kind)))

export interface Entrance {
  code: string
  workspace: string
}

const SHA256_CHECK: Readonly<Record<Exclude<FileServerPlatform, 'windows'>, string>> = { macos: 'shasum -a 256 -c -', linux: 'sha256sum -c -' }

export function installLine(system: FileServerPlatform, script: NonNullable<FileServerInstaller['script']>, { code, workspace }: Entrance): string {
  const { url, sha256 } = script
  const file = new URL(url).pathname.split('/').at(-1)
  if (system === 'windows') {
    return `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; iwr '${url}' -UseBasicParsing -OutFile ${file}; if ((Get-FileHash ${file}).Hash -eq '${sha256}') { powershell -ExecutionPolicy Bypass -File .\\${file} -Code ${code} -Workspace ${workspace} }`
  }
  return `curl -fsSLO '${url}' && echo '${sha256}  ${file}' | ${SHA256_CHECK[system]} && sudo sh ${file} --code ${code} --workspace ${workspace}`
}

/** The machine the person sits at where it can open the program, otherwise Windows: that is what most offices' servers run. Nobody draws on Linux, so a browser there stands on the server, program to open or not. */
export function likelyServer(userAgent: string, installers: readonly FileServerInstaller[]): FileServerInstaller | null {
  const linux = /Linux|X11/.test(userAgent) && !/Android|CrOS/.test(userAgent) ? installers.find(({ system }) => system === 'linux') : undefined
  if (linux) return linux
  const opens = installers.filter(({ href }) => href !== null)
  const own = /Mac OS X|Macintosh/.test(userAgent) && !/iPhone|iPad/.test(userAgent) ? 'macos' : 'windows'
  return opens.find(({ system }) => system === own) ?? opens[0] ?? null
}

/** A NAS takes the program from a container registry and never updates itself. */
export const hostsAsked = (workspace: string, { installers, containerImage }: FileServerOffer, kind: ServerKind): string[] => {
  const programs = kind === 'nas' ? [`https://${containerImage}`] : installers.flatMap(({ script }) => (script ? [script.url] : []))
  return [...new Set([workspace, ...programs].map((address) => new URL(address).host))]
}
