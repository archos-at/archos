import { describe, expect, it } from 'vitest'
import { labelsOf, settingOf, settingsAfterRefresh, startSetting, verdictOf } from './tool-settings'
import type { ConnectorTool } from './vocabulary'

const tool = (name: string, labels: Partial<ConnectorTool> = {}): ConnectorTool => ({
  name,
  title: null,
  description: '',
  inputSchema: { type: 'object' },
  group: 'read',
  changes: false,
  overwrites: false,
  ...labels,
})

describe('how a tool is grouped', () => {
  it('counts a tool as reading only when its server says so', () => {
    expect(labelsOf({ annotations: { readOnlyHint: true } })).toEqual({ group: 'read', changes: false, overwrites: false })
    expect(labelsOf({ annotations: { readOnlyHint: false } }).changes).toBe(true)
    expect(labelsOf({})).toEqual({ group: 'write', changes: true, overwrites: false })
  })

  it('marks what deletes or overwrites', () => {
    expect(labelsOf({ annotations: { destructiveHint: true } }).overwrites).toBe(true)
    expect(labelsOf({ annotations: { readOnlyHint: true, destructiveHint: true } }).overwrites).toBe(false)
  })

  it('puts a tool with a screen of its own under interactive and keeps whether it changes something', () => {
    expect(labelsOf({ _meta: { ui: { resourceUri: 'ui://board' } } })).toEqual({ group: 'interactive', changes: true, overwrites: false })
    expect(labelsOf({ annotations: { readOnlyHint: true }, _meta: { 'ui/resourceUri': 'ui://board' } }).changes).toBe(false)
  })
})

describe('the setting of a tool', () => {
  it('starts at allow for reading and at approval for everything else', () => {
    expect(startSetting({ changes: false })).toBe('allow')
    expect(startSetting({ changes: true })).toBe('approval')
  })

  it('is the person’s own choice once they made one, and a tool named like an object property is no exception', () => {
    expect(settingOf({ share: 'blocked' }, { name: 'share', changes: true })).toBe('blocked')
    expect(settingOf({}, { name: 'constructor', changes: true })).toBe('approval')
  })

  it.each([
    ['blocked', false, 'hidden'],
    ['ask', false, 'asks'],
    ['approval', false, 'asks'],
    ['allow', false, 'runs'],
    ['blocked', true, 'hidden'],
    ['allow', true, 'asks'],
  ] as const)('%s, in a chat that read restricted content (%s), %s', (setting, restricted, verdict) => {
    expect(verdictOf(setting, restricted)).toBe(verdict)
  })
})

describe('when the server’s tool list changes', () => {
  it('drops a standing yes to a tool that is gone, and keeps a block or an ask for when it comes back', () => {
    const settings = { search: 'ask', gone: 'blocked', left: 'allow' } as const
    const before = [tool('search'), tool('gone'), tool('left')]
    const without = settingsAfterRefresh(settings, before, [tool('search')])
    expect(without).toEqual({ search: 'ask', gone: 'blocked' })
    expect(settingOf(settingsAfterRefresh(without, [tool('search')], before), { name: 'gone', changes: false })).toBe('blocked')
  })

  it('takes a standing yes back once the tool reaches further than when it was given', () => {
    const now = [tool('sync', { changes: true, group: 'write' })]
    expect(settingsAfterRefresh({ sync: 'allow' }, [tool('sync')], now)).toEqual({})
    expect(settingsAfterRefresh({ sync: 'allow' }, now, [tool('sync', { changes: true, group: 'write', overwrites: true })])).toEqual({})
    expect(settingsAfterRefresh({ sync: 'allow' }, now, now)).toEqual({ sync: 'allow' })
  })

  it('goes on asking for a tool that suddenly calls itself reading', () => {
    expect(settingsAfterRefresh({}, [tool('sync', { changes: true })], [tool('sync')])).toEqual({ sync: 'approval' })
    expect(settingsAfterRefresh({ sync: 'allow' }, [tool('sync', { changes: true })], [tool('sync')])).toEqual({ sync: 'allow' })
  })

  it('never loosens a block or an ask', () => {
    const now = [tool('sync', { changes: true })]
    expect(settingsAfterRefresh({ sync: 'blocked' }, [tool('sync')], now)).toEqual({ sync: 'blocked' })
    expect(settingsAfterRefresh({ sync: 'ask' }, [tool('sync')], now)).toEqual({ sync: 'ask' })
  })
})
