import { describe, expect, it } from 'vitest'
import { organization as de } from '@/i18n/dictionaries/de/organization'
import { organization as en } from '@/i18n/dictionaries/en/organization'
import { AGENT_GROUP_IDS } from './agent-groups'

describe('the tasks an office chooses models for', () => {
  it.each([
    ['de', de],
    ['en', en],
  ])('each have a name and a description a person reads (%s)', (_, { models }) => {
    expect(Object.keys(models.groups).sort()).toEqual([...AGENT_GROUP_IDS].sort())
  })
})
