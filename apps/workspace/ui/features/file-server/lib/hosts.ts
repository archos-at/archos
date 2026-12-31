import type { FileServerOffer } from '@/lib/file-server/wire'
import { hostsAsked, type ServerKind } from './installer'

/** Where a host sends whoever fetches a file from it. A firewall has to let that through too. */
const LEADS_TO: Readonly<Record<string, string>> = { 'github.com': '*.githubusercontent.com', 'ghcr.io': '*.githubusercontent.com' }

export const hostsReached = (workspace: string, offer: FileServerOffer, kind: ServerKind): string[] => [
  ...new Set(hostsAsked(workspace, offer, kind).flatMap((host) => [host, LEADS_TO[host] ?? host])),
]

export const listed = (hosts: readonly string[], locale: string): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(hosts)
