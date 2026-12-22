// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { PxBox } from './change-mark-layout'
import { layOutPlanTags, letterTag, PIN_PX, type Share, type TagLayout, type TagSpot, type TagToLay } from './plan-tag-layout'

const SIZE = { width: 1000, height: 800 }

const overlap = (a: PxBox, b: PxBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const pin = (id: string, x: number, y: number): TagToLay => ({ id, kind: 'pin', point: { x, y }, w: PIN_PX, h: PIN_PX })
const letter = (name: string, x: number, y: number): TagToLay => ({ id: letterTag(name), kind: 'letter', point: { x, y }, w: 24, h: 24 })

/** Text given in px, as the share of the page the layer reads it as. */
const textAt = (x: number, y: number, w: number, h: number): Share => ({ x: x / SIZE.width, y: y / SIZE.height, w: w / SIZE.width, h: h / SIZE.height })

const pointOf = (tag: TagToLay): PxBox => ({ x: tag.point.x * SIZE.width - 1, y: tag.point.y * SIZE.height - 1, w: 2, h: 2 })

function bodyOf(tag: TagToLay, spot: TagSpot): PxBox {
  const x = tag.point.x * SIZE.width + spot.dx
  const y = tag.point.y * SIZE.height + spot.dy
  return tag.kind === 'pin' ? { x, y: y - tag.h, w: tag.w, h: tag.h } : { x: x - tag.w / 2, y: y - tag.h / 2, w: tag.w, h: tag.h }
}

/** What a person sees go wrong: a tag over the plan's text or a change label, over another tag, or over another tag's point. */
function trouble(layout: TagLayout, tags: readonly TagToLay[], blocked: readonly Share[]): string[] {
  const found: string[] = []
  const px = (share: Share): PxBox => ({ x: share.x * SIZE.width, y: share.y * SIZE.height, w: share.w * SIZE.width, h: share.h * SIZE.height })
  tags.forEach((tag, at) => {
    const body = bodyOf(tag, layout.get(tag.id)!)
    for (const box of blocked) if (overlap(body, px(box))) found.push(`${tag.id} covers text`)
    for (const other of tags.slice(at + 1)) if (overlap(body, bodyOf(other, layout.get(other.id)!))) found.push(`${tag.id} covers ${other.id}`)
    for (const other of tags) {
      const letterOverPin = tag.kind === 'letter' && other.kind === 'pin'
      if (other !== tag && !letterOverPin && overlap(body, pointOf(other))) found.push(`${tag.id} covers the point of ${other.id}`)
    }
  })
  return found
}

describe('where a pin or a letter stands on the plan', () => {
  it('keeps the classic spot, body up right of the point and tip on it, where nothing is in the way', () => {
    const tags = [pin('a1', 0.5, 0.5), letter('A', 0.2, 0.2)]
    const layout = layOutPlanTags({ tags, text: [], labels: [], size: SIZE })

    expect(layout.get('a1')).toEqual({ slot: 0, dx: 0, dy: 0, end: null })
    expect(layout.get(letterTag('A'))).toEqual({ slot: 0, dx: 0, dy: 0, end: null })
  })

  it('steps off a room stamp a short leader away, its body on the page and clear of its own point', () => {
    const stamp = textAt(505, 380, 55, 12)
    const tags = [pin('a8', 0.5, 0.5)]
    const layout = layOutPlanTags({ tags, text: [stamp], labels: [], size: SIZE })
    const spot = layout.get('a8')!
    const body = bodyOf(tags[0]!, spot)

    expect(spot.end).not.toBeNull()
    expect(trouble(layout, tags, [stamp])).toEqual([])
    expect(overlap(body, pointOf(tags[0]!))).toBe(false)
    expect(spot.end).toEqual({ x: body.x + body.w / 2 - 500, y: body.y + body.h / 2 - 400 })
    expect(Math.hypot(spot.end!.x, spot.end!.y)).toBeLessThan(48)
  })

  it('stands clear of a change’s label or fold as of text', () => {
    const label = textAt(498, 370, 40, 18)
    const tags = [pin('a10', 0.5, 0.5), letter('B', 0.52, 0.475)]
    const layout = layOutPlanTags({ tags, text: [], labels: [label], size: SIZE })

    expect(layout.get('a10')!.end).not.toBeNull()
    expect(layout.get(letterTag('B'))!.end).not.toBeNull()
    expect(trouble(layout, tags, [label])).toEqual([])
  })

  it('lays the answer’s letter first, so the pin under it is the one that steps aside', () => {
    const tags = [pin('a8', 0.3, 0.3), letter('A', 0.3, 0.3)]
    const layout = layOutPlanTags({ tags, text: [], labels: [], size: SIZE })

    expect(layout.get(letterTag('A'))!.end).toBeNull()
    expect(layout.get('a8')!.end).not.toBeNull()
    expect(trouble(layout, tags, [])).toEqual([])
  })

  it('never covers a neighbouring pin or its point', () => {
    const tags = [pin('a1', 0.5, 0.5), pin('a2', 0.52, 0.5), pin('a3', 0.5, 0.47)]
    const layout = layOutPlanTags({ tags, text: [], labels: [], size: SIZE })

    expect(trouble(layout, tags, [])).toEqual([])
    expect([...layout.values()].some((spot) => spot.end !== null)).toBe(true)
  })

  it('keeps a pin on the page near its edge', () => {
    const tags = [pin('a1', 0.002, 0.04)]
    const text = [textAt(0, 4, 30, 30)]
    const spot = layOutPlanTags({ tags, text, labels: [], size: SIZE }).get('a1')!
    const body = bodyOf(tags[0]!, spot)

    expect(spot.end).not.toBeNull()
    expect(body.x).toBeGreaterThanOrEqual(0)
    expect(body.y).toBeGreaterThanOrEqual(0)
  })

  it('keeps the classic spot where no spot near is free', () => {
    const tags = [pin('a1', 0.5, 0.5)]
    const layout = layOutPlanTags({ tags, text: [textAt(400, 300, 200, 200)], labels: [], size: SIZE })

    expect(layout.get('a1')).toEqual({ slot: 0, dx: 0, dy: 0, end: null })
  })

  it('keeps a spot it stood on at rest while that stays free, and returns to its point once that is free', () => {
    const tags = [pin('a1', 0.5, 0.5)]
    const text = [textAt(503, 381, 18, 14)]
    const first = layOutPlanTags({ tags, text, labels: [], size: SIZE })
    const lowerLeft = 12
    const held = layOutPlanTags({ tags, text, labels: [], size: SIZE, previous: new Map([['a1', { ...first.get('a1')!, slot: lowerLeft }]]) })

    expect(first.get('a1')!.slot).not.toBe(lowerLeft)
    expect(held.get('a1')!.slot).toBe(lowerLeft)
    expect(trouble(held, tags, text)).toEqual([])
    expect(layOutPlanTags({ tags, text: [], labels: [], size: SIZE, previous: held }).get('a1')!.end).toBeNull()
  })

  it('lays letters before pins whatever order they arrive in', () => {
    const pins = [pin('a1', 0.5, 0.5), pin('a2', 0.52, 0.5)]
    const text = [textAt(505, 380, 55, 12)]
    const once = layOutPlanTags({ tags: [...pins, letter('A', 0.51, 0.49)], text, labels: [], size: SIZE })
    const again = layOutPlanTags({ tags: [letter('A', 0.51, 0.49), ...pins], text, labels: [], size: SIZE })

    expect(Object.fromEntries(again)).toEqual(Object.fromEntries(once))
  })

  it('finds room among thousands of text runs on a dense plan', () => {
    const text: Share[] = []
    for (let column = 0; column < 80; column++) {
      for (let row = 0; row < 60; row++) {
        if (Math.abs(column - 40) < 3 && Math.abs(row - 30) < 3) continue
        text.push(textAt(column * 12.5, row * 13.3, 10, 6))
      }
    }
    const tags = [pin('a1', 0.5, 0.5), letter('A', 0.49, 0.51)]
    const layout = layOutPlanTags({ tags, text, labels: [], size: SIZE })

    expect(text.length).toBeGreaterThan(4000)
    expect(trouble(layout, tags, text)).toEqual([])
  })

  it('draws every tag on its point while the page has no size yet', () => {
    const layout = layOutPlanTags({ tags: [pin('a1', 0.5, 0.5)], text: [textAt(500, 380, 30, 30)], labels: [], size: { width: 0, height: 0 } })
    expect(layout.get('a1')!.end).toBeNull()
  })
})
