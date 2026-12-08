import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { TrackedFile } from '@/features/documents/types'
import { useComposerSubject } from './use-composer-subject'

const upload = (id: string, fileName: string, uploadedAt: string): TrackedFile => ({
  id,
  serverFileId: id,
  fileName,
  fileSize: 1,
  status: 'success',
  progress: 100,
  uploadedAt,
})

const A = upload('doc-a', 'Leitfaden.pdf', '2026-12-08T10:00:00.000Z')
const B = upload('doc-b', 'Baubeschreibung.pdf', '2026-12-08T10:05:00.000Z')
const C = upload('doc-c', 'Protokoll.pdf', '2026-12-08T10:09:00.000Z')

const subjectId = (): string | null => useChatStore.getState().composerSubject?.resourceId ?? null

describe('the next question is about the file uploaded last (KAN-105: every answer came from the first upload)', () => {
  beforeEach(() => useChatStore.setState({ composerSubject: null }))

  test('a second upload moves the subject, and the server’s newest-first list does not move it back', () => {
    const { rerender } = renderHook(({ files }) => useComposerSubject(files), { initialProps: { files: [A] } })
    expect(subjectId()).toBe('doc-a')
    rerender({ files: [A, B] })
    expect(subjectId()).toBe('doc-b')
    rerender({ files: [B, A] })
    expect(subjectId()).toBe('doc-b')
    rerender({ files: [C, B, A] })
    expect(subjectId()).toBe('doc-c')
  })

  test('a chat opened again asks about its newest file, not its oldest', () => {
    renderHook(() => useComposerSubject([C, B, A]))
    expect(subjectId()).toBe('doc-c')
  })

  test('one batch stamps its files alike: the same one of them stays the subject, whatever order the list holds them in', () => {
    const plan = upload('doc-plan', 'Plan.pdf', '2026-12-08T10:09:00.000Z')
    const bescheid = upload('doc-bescheid', 'Bescheid.pdf', '2026-12-08T10:09:00.000Z')
    const { rerender } = renderHook(({ files }) => useComposerSubject(files), { initialProps: { files: [bescheid, plan] } })
    expect(subjectId()).toBe('doc-plan')
    rerender({ files: [plan, bescheid] })
    expect(subjectId()).toBe('doc-plan')
  })

  test('a file the person chose themselves stays the subject when another upload settles', () => {
    const { rerender } = renderHook(({ files }) => useComposerSubject(files), { initialProps: { files: [A] } })
    useChatStore.getState().setComposerSubject({ resourceType: 'document', resourceId: 'doc-shelf', title: 'Norm', shelf: 'project' })
    rerender({ files: [B, A] })
    expect(subjectId()).toBe('doc-shelf')
  })
})
