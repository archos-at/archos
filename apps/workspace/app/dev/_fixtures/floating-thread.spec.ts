// @disk-inputs: app/dev/**
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const DEV = join(__dirname, '..')

it('draws every previewed thread under the floating composer, as the app does', () => {
  const inFlow = readdirSync(DEV, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx') && file !== join('_fixtures', 'floating-thread.tsx'))
    .filter((file) => /<ChatArea\b/.test(readFileSync(join(DEV, file), 'utf8')))

  expect(inFlow, 'render <FloatingThread> from app/dev/_fixtures/floating-thread instead of <ChatArea>').toEqual([])
})
