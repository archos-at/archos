import { describe, expect, it } from 'vitest'
import { hidesOfficeOnly, isOfficeOnly, walkOf } from './walk'
import type { WalkSheet } from './wire'

const item = (number: number, officeOnly: boolean) => ({ annotationId: `item-${number}`, number, title: `Item ${number}`, officeOnly })

/** The story's set (data.py SET): A-101 one shown and one office only, A-102 the sheet on screen, A-201 four shown and two office only. */
const SET: WalkSheet[] = [
  { documentId: 'a-101', name: 'A-101', items: [item(1, false), item(2, true)] },
  {
    documentId: 'a-102',
    name: 'A-102',
    items: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map((number) => item(number, ![12, 16].includes(number))),
  },
  { documentId: 'a-201', name: 'A-201', items: [item(3, false), item(4, true), item(5, false), item(6, true), item(7, false), item(8, false)] },
]

describe('walkOf', () => {
  it('counts the office-only items it passes over while someone from outside is present (v6)', () => {
    const walk = walkOf(SET, { documentId: 'a-102', annotationId: 'item-12' }, true)
    expect(walk).toMatchObject({ hiding: true, position: 2, total: 7, skippedSoFar: 2, onThisSheet: 8 })
    expect(walk.previous).toEqual({ documentId: 'a-101', annotationId: 'item-1' })
    expect(walk.next).toEqual({ documentId: 'a-102', annotationId: 'item-16' })
    expect(walk.nextSheet).toEqual({ documentId: 'a-201', annotationId: 'item-3', name: 'A-201', title: 'Item 3' })
  })

  it('never steps onto an office-only item while hiding them', () => {
    const walk = walkOf(SET, { documentId: 'a-102', annotationId: 'item-16' }, true)
    expect(walk.next).toEqual({ documentId: 'a-201', annotationId: 'item-3' })
    expect(walkOf(SET, { documentId: 'a-201', annotationId: 'item-3' }, true).next).toEqual({ documentId: 'a-201', annotationId: 'item-5' })
  })

  it('walks every item and counts nothing as skipped with only the office in the room', () => {
    const walk = walkOf(SET, { documentId: 'a-102', annotationId: 'item-12' }, false)
    expect(walk).toMatchObject({ hiding: false, position: 4, total: 18, skippedSoFar: 0, onThisSheet: 0 })
    expect(walk.next).toEqual({ documentId: 'a-102', annotationId: 'item-13' })
  })

  it('offers the first item of the sheet while none is open', () => {
    const walk = walkOf(SET, { documentId: 'a-102', annotationId: null }, true)
    expect(walk.position).toBeNull()
    expect(walk.next).toEqual({ documentId: 'a-102', annotationId: 'item-12' })
    expect(walk.previous).toEqual({ documentId: 'a-101', annotationId: 'item-1' })
    expect(walk.skippedSoFar).toBe(1)
  })

  it('has no next sheet on the last one', () => {
    expect(walkOf(SET, { documentId: 'a-201', annotationId: 'item-8' }, true)).toMatchObject({ next: null, nextSheet: null })
  })
})

describe('office only', () => {
  it('is an item shared with no guest, raised by none and held by none', () => {
    expect(isOfficeOnly({ sharedWith: [], createdBy: 'user_1', assigneeUserId: 'user_2' })).toBe(true)
    expect(isOfficeOnly({ sharedWith: ['*'], createdBy: 'user_1', assigneeUserId: null })).toBe(false)
    expect(isOfficeOnly({ sharedWith: ['guest_1'], createdBy: 'user_1', assigneeUserId: null })).toBe(false)
    expect(isOfficeOnly({ sharedWith: [], createdBy: 'guest_1', assigneeUserId: null })).toBe(false)
    expect(isOfficeOnly({ sharedWith: [], createdBy: 'user_1', assigneeUserId: 'guest_2' })).toBe(false)
  })

  it('hides while anyone from outside is present, not while one is only invited', () => {
    expect(hidesOfficeOnly([{ external: true, present: true }, { external: false, present: true }])).toBe(true)
    expect(hidesOfficeOnly([{ external: true, present: false }, { external: false, present: true }])).toBe(false)
  })
})
