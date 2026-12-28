import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import contract from '../../../../contracts/file-server-release.json' with { type: 'json' }
import { digest, laterThan, offeredProgram, openEnvelope, PINNED_KEYS, Untrusted } from './release.ts'

const { keys, envelope, manifest } = contract.example
const offer = contract.offer.example
const linux = { keys, platform: 'linux' as const, arch: 'x64' }

function signed(content: unknown) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const payload = Buffer.from(JSON.stringify(content))
  const signature = sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64')
  return {
    keys: { own: publicKey.export({ type: 'spki', format: 'pem' }) as string },
    envelope: { keyId: 'own', payload: payload.toString('base64'), signature },
    offer: { version: (content as { version: string }).version, url: 'https://downloads.example.com/release.json', sha256: digest(payload), signature },
  }
}

describe('a release', () => {
  test('opens with the key of the contract’s example', () => {
    expect(openEnvelope(envelope, keys).manifest).toMatchObject({ version: manifest.version, schema: 1 })
  })

  test('is worth nothing without a pinned key, and the example’s key is not pinned', () => {
    expect(() => openEnvelope(envelope)).toThrow(new Untrusted('key'))
    expect(Object.values(PINNED_KEYS)).not.toContain(keys['file-server-release-example'])
    expect(() => openEnvelope({ ...envelope, keyId: '__proto__' }, keys)).toThrow(new Untrusted('key'))
  })

  test('is refused when one byte of it or of its signature changed', () => {
    const payload = Buffer.from(envelope.payload, 'base64')
    payload[40]! ^= 1
    expect(() => openEnvelope({ ...envelope, payload: payload.toString('base64') }, keys)).toThrow(new Untrusted('signature'))
    const signature = Buffer.from(envelope.signature, 'base64')
    signature[3]! ^= 1
    expect(() => openEnvelope({ ...envelope, signature: signature.toString('base64') }, keys)).toThrow(new Untrusted('signature'))
    expect(() => openEnvelope({ ...envelope, signature: signature.subarray(0, 63).toString('base64') }, keys)).toThrow(new Untrusted('signature'))
  })

  test('gives each computer its own program', () => {
    expect(offeredProgram(offer, envelope, linux)).toMatchObject({ system: 'linux', file: `file-server-linux-x64-${manifest.version}` })
    expect(offeredProgram(offer, envelope, { ...linux, platform: 'win32' })).toMatchObject({ system: 'windows' })
    expect(() => offeredProgram(offer, envelope, { ...linux, arch: 'arm64' })).toThrow(new Untrusted('system'))
  })

  test('has to be the one that was offered', () => {
    for (const other of [{ version: '0.1.0.149' }, { sha256: '0'.repeat(64) }, { signature: 'AAAA' }]) {
      expect(() => offeredProgram({ ...offer, ...other }, envelope, linux)).toThrow(new Untrusted('offer'))
    }
  })

  test('cannot name a file somewhere else, even signed', () => {
    for (const file of ['../../etc/passwd', '/bin/sh', 'https://elsewhere.example.com/x', 'a\\b', '.hidden', '']) {
      const made = signed({ ...manifest, artifacts: [{ ...manifest.artifacts[1], file }] })
      expect(() => offeredProgram(made.offer, made.envelope, { ...linux, keys: made.keys })).toThrow(new Untrusted('manifest'))
    }
  })
})

test('versions are compared number by number', () => {
  expect(laterThan('0.1.0.10', '0.1.0.9')).toBe(true)
  expect(laterThan('0.2', '0.1.9.9')).toBe(true)
  expect(laterThan('0.1.0', '0.1.0.0')).toBe(false)
  expect(laterThan('0.1.0.9', '0.1.0.10')).toBe(false)
})
