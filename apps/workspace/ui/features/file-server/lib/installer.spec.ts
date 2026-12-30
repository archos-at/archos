// @disk-inputs: ../file-server/build/container/compose.yaml
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { fileServer } from '@/i18n/dictionaries/en/file-server'
import { IMAGE, INSTALLERS } from '../fixtures'
import { composeText } from './compose'
import { hostsAsked, installLine, kindsOffered, likelyServer } from './installer'

const NOTES = fileServer.connect.nasNotes
const ENTRANCE = { code: '7K3QD-M9XTB-4RWHZ-P2VCE', workspace: 'https://office.example' }
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'

describe('the program to install', () => {
  it('is offered for the systems the release has it for, and for a NAS only with a container', () => {
    expect(kindsOffered({ installers: INSTALLERS, containerImage: IMAGE })).toEqual(['windows', 'macos', 'linux', 'nas'])
    expect(kindsOffered({ installers: INSTALLERS.slice(0, 1), containerImage: null })).toEqual(['windows'])
    expect(kindsOffered({ installers: [], containerImage: null })).toEqual([])
  })

  it.each([[MAC, 'macos'], [WINDOWS, 'windows'], [LINUX, 'linux'], [ANDROID, 'windows'], [PHONE, 'windows']])('is offered with one button for the machine that can open it: %s', (agent, system) => {
    expect(likelyServer(agent, INSTALLERS)?.system).toBe(system)
  })

  it('is offered for Windows on a Mac whose app was not released, and with no button when nothing opens by itself', () => {
    const lineOnly = (systems: readonly string[]) => INSTALLERS.map((one) => (systems.includes(one.system) ? { ...one, href: null } : one))
    expect(likelyServer(MAC, lineOnly(['macos']))?.system).toBe('windows')
    expect(likelyServer(MAC, lineOnly(['macos', 'windows']))).toBeNull()
  })

  it('names whom it speaks to, each once', () => {
    const offer = { installers: INSTALLERS, containerImage: IMAGE }
    expect(hostsAsked(ENTRANCE.workspace, offer, 'windows')).toEqual(['office.example', 'downloads.example.com'])
    expect(hostsAsked(ENTRANCE.workspace, offer, 'nas')).toEqual(['office.example', 'ghcr.io'])
  })
})

describe('the line', () => {
  const line = (system: 'windows' | 'macos' | 'linux') => installLine(system, INSTALLERS.find((one) => one.system === system)!.script!, ENTRANCE)
  it.each(['windows', 'macos', 'linux'] as const)('runs the script only when it is the published one: %s', (system) => {
    expect(line(system)).not.toContain('\n')
    expect(line(system).indexOf('5c5c')).toBeLessThan(line(system).lastIndexOf(system === 'windows' ? 'powershell' : 'sh install'))
  })

  it('reaches a download that asks for TLS 1.2 from a Windows whose browser was never opened', () => {
    const [before, download] = line('windows').split('iwr ')
    expect(before).toContain("SecurityProtocol = 'Tls12'")
    expect(download).toMatch(/^'[^']+' -UseBasicParsing /)
  })

  it('carries the code and the address of the workspace, so nobody types them', () => {
    expect(line('windows')).toMatch(/-Code 7K3QD-M9XTB-4RWHZ-P2VCE -Workspace https:\/\/office\.example }$/)
    expect(line('linux')).toMatch(/sha256sum .* --code 7K3QD-M9XTB-4RWHZ-P2VCE --workspace https:\/\/office\.example$/)
    expect(line('macos')).toMatch(/shasum -a 256 .* --code 7K3QD-M9XTB-4RWHZ-P2VCE --workspace https:\/\/office\.example$/)
  })
})

describe('the text for a NAS', () => {
  it('is the container the build tries, with the image, the code and the address filled in', () => {
    const tried = readFileSync(new URL('../../../../../file-server/build/container/compose.yaml', import.meta.url), 'utf8')
    const filled = tried.replace('file-server:latest', IMAGE).replace('XXXXX-XXXXX-XXXXX-XXXXX', ENTRANCE.code).replace('https://app.example.com', ENTRANCE.workspace)
    expect(composeText(IMAGE, ENTRANCE, NOTES)).toBe(filled)
  })

  it('starts nothing when a path is wrong, instead of sharing an empty folder made for it', () => {
    const { volumes } = parse(composeText(IMAGE, ENTRANCE, NOTES)).services['file-server'] as { volumes: (string | { target: string })[] }
    const folders = volumes.filter((one) => typeof one !== 'string')
    expect(folders.map(({ target }) => target)).toEqual(['/folders/Projekte', '/folders/Archiv'])
    for (const folder of folders) expect(folder).toMatchObject({ type: 'bind', read_only: true, bind: { create_host_path: false } })
  })

  it('says whose right to read counts, and lets a group be named without rewriting it', () => {
    const text = composeText(IMAGE, ENTRANCE, NOTES)
    expect(text).toMatch(/# Who may read.*\n {4}user:/)
    expect(parse(text).services['file-server'].group_add).toBeUndefined()
    expect(parse(text.replace(/# (?=group_add)/, '')).services['file-server'].group_add).toEqual(['65536'])
    expect(text).toContain('/share/Projekte')
  })
})
