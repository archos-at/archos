// @vitest-environment node
// @disk-inputs: app/app/(shell)/projects/**
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { getRedirectUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, test } from 'vitest'

import { nextConfig } from './next.config'

const ORIGIN = 'https://office.test'

const answerTo = async (path: string): Promise<{ status: number; location: string | null }> => {
  const response = await unstable_getResponseFromNextConfig({ url: `${ORIGIN}${path}`, nextConfig })
  return { status: response.status, location: getRedirectUrl(response)?.replace(ORIGIN, '') ?? null }
}

const PROJECTS_PAGES = join(__dirname, 'app/app/(shell)/projects')

function staticAddressesBesideAProject(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[[@_]/.test(entry.name))
    .flatMap((entry) =>
      entry.name.startsWith('(') ? staticAddressesBesideAProject(join(dir, entry.name)) : [`/app/projects/${entry.name}`],
    )
}

describe('a project’s own address', () => {
  test('answers a temporary redirect to its chat before anything is rendered, query kept', async () => {
    expect(await answerTo('/app/projects/p1')).toEqual({ status: 307, location: '/app/projects/p1/chat' })
    expect(await answerTo('/app/projects/p1?session=s1')).toEqual({ status: 307, location: '/app/projects/p1/chat?session=s1' })
  })

  test('leaves the overview and every page inside a project alone', async () => {
    for (const path of ['/app/projects', '/app/projects/p1/chat', '/app/projects/p1/files']) {
      expect((await answerTo(path)).location).toBeNull()
    }
  })

  test('takes no page that stands beside the projects', async () => {
    for (const path of staticAddressesBesideAProject(PROJECTS_PAGES)) {
      expect((await answerTo(path)).location, `${path} is a page of its own: keep it out of the project redirect`).toBeNull()
    }
  })
})
