import { describe, expect, test } from 'vitest'
import { proxyFor, proxyInMacSettings, proxyInWinHttp, systemProxy } from './system-proxy.ts'

const TARGET = 'https://app.example.com'

describe('the computer’s own proxy', () => {
  test.each([
    ['English', 'Current WinHTTP proxy settings:\r\n\r\n    Proxy Server(s) :  proxy.office.local:8080\r\n    Bypass List     :  <local>\r\n', 'http://proxy.office.local:8080'],
    ['German', 'Aktuelle WinHTTP-Proxyeinstellungen:\r\n\r\n    Proxyserver:  http=a:80;https=proxy.office.local:3128\r\n    Umgehungsliste:  (none)\r\n', 'http://proxy.office.local:3128'],
    ['none', 'Current WinHTTP proxy settings:\r\n\r\n    Direct access (no proxy server).\r\n', null],
  ])('Windows services, %s', (_, said, proxy) => {
    expect(proxyInWinHttp(said)).toBe(proxy)
  })

  test('macOS', () => {
    const said = '<dictionary> {\n  HTTPSEnable : 1\n  HTTPSPort : 8443\n  HTTPSProxy : proxy.office.local\n}'
    expect(proxyInMacSettings(said)).toBe('http://proxy.office.local:8443')
    expect(proxyInMacSettings(said.replace('Enable : 1', 'Enable : 0'))).toBeNull()
  })

  test('Windows prefers what the person’s own settings say about this address', async () => {
    const run = async (command: string) => (command.endsWith('\\powershell.exe') ? 'http://pac-answer.local:8080/\r\n' : 'x :  other:80')
    await expect(systemProxy(TARGET, 'win32', run)).resolves.toMatch(/^http:\/\/pac-answer\.local:8080/)
  })

  test('a computer that answers nothing has none', async () => {
    await expect(systemProxy(TARGET, 'win32', async () => Promise.reject(new Error('blocked')))).resolves.toBeNull()
  })
})

test('the environment comes before what was noted, and this computer itself is asked without a proxy', async () => {
  await expect(proxyFor(TARGET, 'http://noted:1', { HTTPS_PROXY: 'http://set:2' })).resolves.toBe('http://set:2')
  await expect(proxyFor(TARGET, 'http://noted:1', {})).resolves.toBe('http://noted:1')
  await expect(proxyFor('http://localhost:3000', 'http://noted:1', { HTTPS_PROXY: 'http://set:2' })).resolves.toBeNull()
})
