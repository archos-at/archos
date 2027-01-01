import 'server-only'
import { z } from 'zod'
import { appOriginOf } from '@/lib/app-origin'

export const RELEASE_PRODUCTS = ['cad', 'file-server'] as const
export type ReleaseProduct = (typeof RELEASE_PRODUCTS)[number]

const TOKEN = 'RELEASE_SOURCE_TOKEN'
const GITHUB_API = 'https://api.github.com/'
const GITHUB_DOWNLOAD = /^\/([\w.-]+)\/([\w.-]+)\/releases\/download\/([\w.-]+)\/release\.json$/
const assetsSchema = z.object({ assets: z.array(z.object({ name: z.string(), url: z.url() })) })

export interface FileWanted {
  signal?: AbortSignal
  /** The `Range` header of the person or program asking, passed on so that a cut download goes on where it stopped. */
  range?: string | null
}

export interface ReleaseOrigin {
  address: URL
  /** The workspace hands the files out itself, because whoever would fetch them cannot. */
  served: boolean
  envelope(init: RequestInit): Promise<Response>
  file(name: string, wanted?: FileWanted): Promise<Response>
}

interface GithubRelease {
  repository: string
  tag: string
  token: string
}

/** A token and a GitHub release address together say the source is private; the token goes to GitHub's API and nowhere else. */
function privateRelease(address: URL, env: NodeJS.ProcessEnv): GithubRelease | null {
  const token = env[TOKEN]?.trim()
  const named = address.host === 'github.com' ? GITHUB_DOWNLOAD.exec(address.pathname) : null
  return token && named ? { repository: `${named[1]}/${named[2]}`, tag: named[3], token } : null
}

async function githubFile(source: GithubRelease, name: string, { signal, range }: FileWanted, fetcher: typeof fetch): Promise<Response> {
  const headers = { authorization: `Bearer ${source.token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'release-downloads' }
  const release = await fetcher(`${GITHUB_API}repos/${source.repository}/releases/tags/${source.tag}`, {
    signal,
    cache: 'no-store',
    headers: { ...headers, accept: 'application/vnd.github+json' },
  })
  if (!release.ok) {
    console.error(`[releases] GitHub answered ${release.status} for ${source.repository} ${source.tag}; does ${TOKEN} still read that repository?`)
    return new Response(null, { status: 502 })
  }
  const asset = assetsSchema.parse(await release.json()).assets.find((one) => one.name === name)
  if (!asset?.url.startsWith(GITHUB_API)) return new Response(null, { status: 404 })
  const wanted: Record<string, string> = range ? { range } : {}
  const answer = await fetcher(asset.url, { signal, cache: 'no-store', redirect: 'manual', headers: { ...headers, ...wanted, accept: 'application/octet-stream' } })
  const moved = answer.headers.get('location')
  if (!moved || answer.status < 300 || answer.status > 399) return answer
  await answer.body?.cancel()
  return fetcher(new URL(moved, asset.url), { signal, cache: 'no-store', headers: { ...wanted, 'accept-encoding': 'identity' } })
}

export function originOf(product: ReleaseProduct, address: URL, env: NodeJS.ProcessEnv, fetcher: typeof fetch): ReleaseOrigin | null {
  const source = privateRelease(address, env)
  if (!source) {
    return {
      address,
      served: false,
      envelope: (init) => fetcher(address, init),
      file: (name, { signal, range } = {}) => fetcher(new URL(name, address), { signal, cache: 'no-store', headers: range ? { range } : undefined }),
    }
  }
  const origin = appOriginOf(env)
  if (!origin) {
    console.error(`[releases] ${TOKEN} is set, but no WORKOS_REDIRECT_URI says which address to hand the ${product} files out at.`)
    return null
  }
  return {
    address: new URL(`/api/releases/${product}/release.json`, origin),
    served: true,
    envelope: ({ signal }) => githubFile(source, 'release.json', { signal: signal ?? undefined }, fetcher),
    file: (name, wanted = {}) => githubFile(source, name, wanted, fetcher),
  }
}
