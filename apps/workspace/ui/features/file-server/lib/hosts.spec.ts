/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { INSTALLERS, INVITATION } from '../fixtures'
import { hostsReached, listed } from './hosts'

const HERE = 'https://office.example'
const offer = (url: string) => ({ containerImage: 'ghcr.io/office/file-server:1', installers: INSTALLERS.map((one) => ({ ...one, script: { url, sha256: '' } })) })

describe('the addresses a firewall has to let through', () => {
  it('are the ones asked and the ones those lead to, each once', () => {
    expect(hostsReached(HERE, offer('https://github.com/office/releases/install.sh'), 'windows')).toEqual(['office.example', 'github.com', '*.githubusercontent.com'])
    expect(hostsReached(HERE, offer('https://github.com/office/releases/install.sh'), 'nas')).toEqual(['office.example', 'ghcr.io', '*.githubusercontent.com'])
  })

  it('read as one sentence', () => {
    expect(listed(['a.example', 'b.example', 'c.example'], 'de')).toBe('a.example, b.example und c.example')
  })

  it('are only the ones asked where a host hands the file over itself', () => {
    expect(hostsReached(HERE, INVITATION, 'linux')).toEqual(['office.example', 'downloads.example.com'])
  })
})
