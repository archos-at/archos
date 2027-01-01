import { expect, test } from 'vitest'
import { deviceOf } from './device.ts'

test('the shares of one network device hang on it together, everything else on itself', () => {
  const [projects, archive, other, disk] = ['\\\\NAS\\Projekte\\', '\\\\nas\\Archiv\\2019', '\\\\NAS2\\Projekte', 'D:\\Projekte'].map((path, index) => deviceOf({ name: String(index), path }))
  expect(projects).toBe(archive)
  expect(new Set([projects, other, disk]).size).toBe(3)
  expect(deviceOf({ name: 'Lokal', path: '/srv/Projekte' })).toBe('Lokal')
})
