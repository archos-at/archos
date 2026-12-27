import { expect, it } from 'vitest'
import { matterKeyOf, type MatterFacts } from './inbox-matter'

const facts = (overrides: Partial<MatterFacts>): MatterFacts => ({ type: 'conversation.activity', resourceType: 'conversation', resourceId: 'c1', groupKey: 'group', anchorId: null, payload: null, ...overrides })

it('takes everything that happened to one document as one matter', () => {
  const keys = (['annotation.assigned_to_you', 'annotation.activity', 'document.new_revision', 'document.review_requested'] as const).map((type) =>
    matterKeyOf(facts({ type, resourceType: 'document', resourceId: 'd1', anchorId: `${type}-anchor` }))
  )
  expect(new Set(keys)).toEqual(new Set(['document:d1']))
})

it('keeps the runs of one task together, by the task and not by the run', () => {
  const run = (type: MatterFacts['type'], resourceId: string) => matterKeyOf(facts({ type, resourceType: 'project', resourceId, payload: { jobId: 'job-1' } }))
  expect(run('task_run.failed', 'run-1')).toBe('task:job-1')
  expect(run('task_run.completed', 'run-2')).toBe('task:job-1')
})

it('never puts two uploads, chats or unrelated notices together', () => {
  expect(matterKeyOf(facts({ type: 'upload.completed', resourceType: 'upload_batch', resourceId: 'b1' }))).toBe('upload:b1')
  expect(matterKeyOf(facts({}))).toBe('conversation:c1')
  expect(matterKeyOf(facts({ type: 'storage.quota_warning', resourceType: 'organization', resourceId: 'org', groupKey: 'storage:org' }))).toBe('storage:org')
})
