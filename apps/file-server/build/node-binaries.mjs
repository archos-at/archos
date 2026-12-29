import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const NODE_VERSION = '24.24.0'
const ADDRESS = `https://nodejs.org/dist/v${NODE_VERSION}`
const CACHE = process.env.FILE_SERVER_NODE_CACHE ?? join(homedir(), '.cache', 'file-server-node', NODE_VERSION)

/** From the release's SHASUMS256.txt, whose signature the Node.js release keys carry. */
const archive = (name, sha256) => ({ file: `node-v${NODE_VERSION}-${name}.tar.xz`, inside: `node-v${NODE_VERSION}-${name}/bin/node`, sha256 })
export const TARGETS = {
  'linux-x64': { system: 'linux', arch: 'x64', ...archive('linux-x64', 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17') },
  'linux-arm64': { system: 'linux', arch: 'arm64', ...archive('linux-arm64', '1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31') },
  'macos-arm64': { system: 'macos', arch: 'arm64', ...archive('darwin-arm64', 'b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960') },
  'macos-x64': { system: 'macos', arch: 'x64', ...archive('darwin-x64', '9f749d88dc6e897408052afabe47634f9543b3f79a1e019324cbc8adba4c4862') },
  'windows-x64': { system: 'windows', arch: 'x64', file: 'win-x64/node.exe', inside: null, sha256: '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e' },
}
/** The one that can run where this is built; it prepares the program for all the others. */
export const HERE = `${{ linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform]}-${process.arch}`

async function pinned(address, file, sha256) {
  mkdirSync(CACHE, { recursive: true })
  const kept = join(CACHE, file.replace('/', '-'))
  if (!existsSync(kept)) {
    const answer = await fetch(`${address}/${file}`)
    if (!answer.ok) throw new Error(`${address}/${file} answered ${answer.status}`)
    writeFileSync(`${kept}.part`, Buffer.from(await answer.arrayBuffer()))
    renameSync(`${kept}.part`, kept)
  }
  const content = readFileSync(kept)
  const found = createHash('sha256').update(content).digest('hex')
  if (found !== sha256) {
    rmSync(kept)
    throw new Error(`${file} has the hash ${found}, not the pinned ${sha256}`)
  }
  return { kept, content }
}

export async function nodeBinary(target) {
  const { file, inside, sha256 } = TARGETS[target]
  const { kept, content } = await pinned(ADDRESS, file, sha256)
  return inside === null ? content : execFileSync('tar', ['-xJOf', kept, inside], { maxBuffer: 1 << 30 })
}

export async function nodeHere() {
  const path = join(CACHE, `node-${HERE}${process.platform === 'win32' ? '.exe' : ''}`)
  writeFileSync(`${path}.${process.pid}`, await nodeBinary(HERE), { mode: 0o755 })
  renameSync(`${path}.${process.pid}`, path)
  return path
}

export async function nodeLicense() {
  const { file, inside } = TARGETS[HERE]
  await nodeBinary(HERE)
  return execFileSync('tar', ['-xJOf', join(CACHE, file), inside.replace('bin/node', 'LICENSE')], { maxBuffer: 1 << 26 }).toString('utf8')
}

const MAC_SIGNER = {
  address: 'https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F0.29.0',
  'linux-x64': ['apple-codesign-0.29.0-x86_64-unknown-linux-musl', 'dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002'],
  'linux-arm64': ['apple-codesign-0.29.0-aarch64-unknown-linux-musl', '4af92c87ddf52f5f2d1258a3b4e56c7dcb8f1b2468df744976c5f139e031961f'],
}
/** Signs programs for a Mac where there is no `codesign`. */
export async function macSigner() {
  const [name, sha256] = MAC_SIGNER[HERE]
  const { kept } = await pinned(MAC_SIGNER.address, `${name}.tar.gz`, sha256)
  const path = join(CACHE, 'rcodesign')
  writeFileSync(`${path}.${process.pid}`, execFileSync('tar', ['-xzOf', kept, `${name}/rcodesign`], { maxBuffer: 1 << 28 }), { mode: 0o755 })
  renameSync(`${path}.${process.pid}`, path)
  return path
}
