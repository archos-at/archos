// @disk-inputs: ../file-server/build/container/compose.yaml
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { IMAGE, INSTALLERS } from '../fixtures'
import { composeText } from './compose'
import { hostsAsked, installLine, kindsOffered, likelyServer } from './installer'

const ENTRANCE = { code: '7K3QD-M9XTB-4RWHZ-P2VCE', workspace: 'https://office.example' }
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64)'
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'

describe('the program to install', () => {
  it('is offered for the systems the release has it for, and for a NAS only with a container', () => {
    expect(kindsOffered({ installers: INSTALLERS, containerImage: IMAGE })).toEqual(['windows', 'macos', 'linux', 'nas'])
    expect(kindsOffered({ installers: INSTALLERS.slice(0, 1), containerImage: null })).toEqual(['windows'])
    expect(kindsOffered({ installers: [], containerImage: null })).toEqual([])
  })

  it.each([[MAC, 'macos'], [WINDOWS, 'windows'], [LINUX, 'windows'], [PHONE, 'windows']])('is offered with one button for the machine that can open it: %s', (agent, system) => {
    expect(likelyServer(agent, INSTALLERS)?.system).toBe(system)
  })

  it('is offered for Windows on a Mac whose app was not released, and with no button when nothing opens by itself', () => {
    const lineOnly = (systems: readonly string[]) => INSTALLERS.map((one) => (systems.includes(one.system) ? { ...one, href: null } : one))
    expect(likelyServer(MAC, lineOnly(['macos']))?.system).toBe('windows')
    expect(likelyServer(MAC, lineOnly(['macos', 'windows']))).toBeNull()
  })

  it('names whom it speaks to, each once', () => {
    expect(hostsAsked(ENTRANCE.workspace, INSTALLERS)).toEqual(['office.example', 'downloads.example.com'])
  })
})

describe('the line', () => {
  const line = (system: 'windows' | 'macos' | 'linux') => installLine(system, INSTALLERS.find((one) => one.system === system)!.script!, ENTRANCE)
  it.each(['windows', 'macos', 'linux'] as const)('runs the script only when it is the published one: %s', (system) => {
    expect(line(system)).not.toContain('\n')
    expect(line(system).indexOf('5c5c')).toBeLessThan(line(system).lastIndexOf(system === 'windows' ? 'powershell' : 'sh install'))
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
    expect(composeText(IMAGE, ENTRANCE)).toBe(filled)
  })
})
