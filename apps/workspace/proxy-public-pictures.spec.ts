// @disk-inputs: public/**
/**
 * @vitest-environment node
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'

vi.doMock('@workos-inc/authkit-nextjs', () => ({ authkitMiddleware: () => vi.fn() }))

test('no picture lies in public/ where the auth redirect takes it from a page without a session', async () => {
  const { config } = await import('./proxy')
  const matcher = new RegExp(`^${config.matcher[0]}$`)
  const pictures = readdirSync(join(process.cwd(), 'public')).filter((name) => /\.(avif|gif|jpe?g|png|svg|webp)$/.test(name))

  expect(pictures.filter((name) => matcher.test(`/${name}`))).toEqual([])
})
