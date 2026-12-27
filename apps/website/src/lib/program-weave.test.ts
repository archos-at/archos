import { describe, expect, test } from 'bun:test'
import offices from '../data/office-programs.json'
import identity from './identity'
import { NARROW, weave, WIDE, type Fibre } from './program-weave'

const claimed = offices.programs.flatMap((program) =>
  offices.tasks.map((task) => {
    if ((program as { coming?: string[] }).coming?.includes(task)) return { program: program.id, task, cover: 'coming' }
    const claim = (program.does as Record<string, { limited?: boolean } | undefined>)[task]
    return { program: program.id, task, cover: claim === undefined ? 'none' : claim.limited ? 'partly' : 'whole' }
  }),
)

const passes = (fibre: Fibre, point: number): boolean => fibre.pieces.some(([from, to]) => from <= point && point <= to)

describe.each([
  ['wide', WIDE],
  ['narrow', NARROW],
])('the %s weave', (_, layout) => {
  const drawn = weave(layout)

  test('lays one thread per program and one per task, in the order of the data', () => {
    expect(drawn.wefts.map(({ program }) => program.id)).toEqual(offices.programs.map(({ id }) => id))
    expect(drawn.warps.map(({ task }) => task)).toEqual(offices.tasks)
  })

  test('brings a program over a task exactly where its vendor claims the task, partly where only in part', () => {
    for (const { program, task, cover } of claimed) {
      const weft = drawn.wefts.find((thread) => thread.program.id === program)!
      const warp = drawn.warps.find((thread) => thread.task === task)!
      const middle = weft.fibres[Math.floor(weft.fibres.length / 2)]
      const edge = weft.fibres[0]
      const crossing = { program, task, cover }
      expect({ ...crossing, middleOver: passes(middle, warp.centre) }).toEqual({ ...crossing, middleOver: cover !== 'none' })
      expect({ ...crossing, edgeOver: passes(edge, warp.centre) }).toEqual({ ...crossing, edgeOver: cover === 'whole' })
      expect({ ...crossing, warpOver: warp.fibres.every((fibre) => passes(fibre, weft.centre)) }).toEqual({ ...crossing, warpOver: cover === 'none' })
    }
  })

  test('draws a promised task as dashes, unlike one covered in part', () => {
    const crossing = (cover: string) => {
      const { program, task } = claimed.find((claim) => claim.program === 'own' && claim.cover === cover)!
      const { centre } = drawn.warps.find((thread) => thread.task === task)!
      const fibres = drawn.wefts.find((thread) => thread.program.id === program)!.fibres
      const half = layout.warpWidth / 2
      return fibres[Math.floor(fibres.length / 2)].pieces.filter(([from, to]) => to > centre - half && from < centre + half)
    }
    expect(crossing('partly')).toHaveLength(1)
    expect(crossing('coming')).toHaveLength(3)
  })

  test('draws one thread as its own, under the workspace’s name', () => {
    expect(drawn.wefts.filter(({ program }) => program.own).map(({ program }) => [program.id, program.name])).toEqual([['own', identity.name]])
  })
})
