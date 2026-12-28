import { hostname } from 'node:os'
import { type Connection, readConfig, type SharedFolder, writeConfig } from '../config/config.ts'
import { machineId } from '../config/machine.ts'
import { Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { Network, trustSystemCertificates, workspaceOrigin } from './network.ts'
import { proxyFor, proxyFromEnvironment } from './system-proxy.ts'
import { platformOf, readableCode } from './wire.ts'
import { askWhose, introduce, Revoked, Workspace } from './workspace.ts'

export interface CodeOptions {
  dataFolder: string
  workspace: string
  code: string
}

export interface ConnectOptions extends CodeOptions {
  folders: readonly SharedFolder[]
}

const LONGEST_NAME = 120
export const serverName = (): string => hostname().split('.')[0]!.slice(0, LONGEST_NAME) || 'file-server'

export async function officeOf({ dataFolder, workspace, code }: CodeOptions): Promise<string> {
  const { origin, readable } = checked(workspace, code)
  return (await throughProxyOrNot(origin, readConfig(dataFolder).proxy, (network) => askWhose(network, origin, readable))).organizationName
}

function checked(workspace: string, code: string): { origin: string; readable: string } {
  const origin = workspaceOrigin(workspace)
  const readable = readableCode(code)
  if (!readable) throw new Problem('code_missing')
  return { origin, readable }
}

/** Trades the code for this server's own key and keeps it with the settings. A server that was connected before leaves there. */
export async function connectServer({ dataFolder, workspace, code, folders }: ConnectOptions): Promise<Connection> {
  const { origin, readable } = checked(workspace, code)
  if (folders.length === 0) throw new Problem('no_folder')
  const before = readConfig(dataFolder)
  // A code works once, so whether this can be saved is found out before it is spent.
  writeConfig(dataFolder, { ...before, folders: [...folders] })
  const introduction = {
    code: readable,
    machine: machineId(dataFolder),
    name: serverName(),
    platform: platformOf(process.platform),
    version: PROGRAM_VERSION,
    folders: folders.map(({ name, saves }) => ({ name, saves })),
  }
  const { token, organizationName, proxy } = await throughProxyOrNot(origin, before.proxy, (network) => introduce(network, origin, introduction))
  const connection: Connection = { workspace: origin, token, organizationName, connectedAt: new Date().toISOString() }
  writeConfig(dataFolder, { ...before, connection, folders: [...folders], proxy })
  if (before.connection) await leaveQuietly(before.connection, before.proxy)
  return connection
}

async function throughProxyOrNot<Answer>(origin: string, noted: string | null, ask: (network: Network) => Promise<Answer>): Promise<Answer & { proxy: string | null }> {
  trustSystemCertificates()
  const proxy = await proxyFor(origin, noted)
  const fixed = proxy === null || proxyFromEnvironment(process.env) !== null
  for (const [index, way] of (fixed ? [proxy] : [proxy, null]).entries()) {
    const network = new Network(way)
    try {
      return { ...(await ask(network)), proxy: way }
    } catch (error) {
      const other = index === 0 && !fixed && error instanceof Problem && (error.kind === 'unreachable' || error.kind === 'proxy')
      if (!other) throw error
    } finally {
      network.close()
    }
  }
  throw new Problem('unreachable', { host: new URL(origin).host })
}

async function leaveQuietly({ workspace, token }: Connection, proxy: string | null): Promise<boolean> {
  const network = new Network(await proxyFor(workspace, proxy))
  try {
    await new Workspace(network, workspace, token).leave()
    return true
  } catch (error) {
    return error instanceof Revoked
  } finally {
    network.close()
  }
}

/** Forgets the key in any case. False when the workspace could not be told. */
export async function disconnectServer(dataFolder: string): Promise<boolean> {
  const config = readConfig(dataFolder)
  if (!config.connection) throw new Problem('not_connected')
  trustSystemCertificates()
  const told = await leaveQuietly(config.connection, config.proxy)
  writeConfig(dataFolder, { ...config, connection: null })
  return told
}
