import { act } from 'react'
import type { ReactElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import type { TaskRunView } from '../lib/task-view'
import { TaskRunRow } from './task-run-row'

const task: TaskRunView = {
  id: 'task-1',
  kind: 'document',
  title: 'Aktenvermerk Fluchtwege',
  goal: null,
  status: 'succeeded',
  review: 'accepted',
  reviewReason: null,
  filedDocumentId: null,
  conversationId: null,
  runMessageId: null,
  taskId: null,
  trigger: 'delegated',
  requesterUserId: 'user_anna',
  requesterName: 'Anna Berger',
  createdAt: '2026-10-15T11:57:00Z',
  finishedAt: null,
  error: null,
}

const row = (): ReactElement => (
  <I18nProvider initialLocale="de">
    <ul>
      <TaskRunRow projectId="p1" task={task} />
    </ul>
  </I18nProvider>
)

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a run row rendered on the server and hydrated a minute later', () => {
  it('says how long ago from the server’s first paint and does not rewrite it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:30Z'))
    const container = document.createElement('div')
    container.innerHTML = renderToString(row())
    document.body.append(container)
    expect(container.textContent).toContain('vor 3 Minuten')

    vi.setSystemTime(new Date('2026-10-15T12:01:40Z'))
    const recoverable = vi.fn()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, row(), { onRecoverableError: recoverable })
    })
    expect(recoverable).not.toHaveBeenCalled()
    expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/hydrat/i)
    expect(container.textContent).toContain('vor 3 Minuten')
    act(() => root?.unmount())
    container.remove()
  })
})
