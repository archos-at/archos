import type { Pose } from './drawing'
import { DEPTH, FLOORS, LENGTH, PLAN_CUT, UPPER } from './house'

const WHOLE = 99
const NO_CUT = -99

const closed: Pose = {
  yaw: -32,
  pitch: 32,
  x: LENGTH / 2,
  y: DEPTH / 2,
  z: 3.6,
  across: 52,
  cutZ: WHOLE,
  cutY: NO_CUT,
  revision: 1,
  apart: 0,
  taller: 0,
  alone: 0,
  aloneLevel: 0,
}

export const POSES = {
  /** The finished building from the south-west. */
  closed,
  /** The upper storey opened, still in space. */
  opened: { ...closed, pitch: 46, z: 3, cutZ: FLOORS[UPPER] + PLAN_CUT },
  /** The same storey as a plan. */
  plan: { ...closed, yaw: 0, pitch: 90, z: 3, cutZ: FLOORS[UPPER] + PLAN_CUT, across: 44 },
  /** The ground floor as a plan, for the way out. */
  ground: { ...closed, revision: 0, yaw: 0, pitch: 90, z: 0, cutZ: FLOORS[0] + PLAN_CUT, across: 46 },
  /** The same plan standing upright, for a narrow screen. */
  groundUpright: { ...closed, revision: 0, yaw: 90, pitch: 90, z: 0, cutZ: FLOORS[0] + PLAN_CUT, across: 27 },
  /** The storeys lifted off each other. */
  exploded: { ...closed, yaw: -36, pitch: 30, z: 9.4, apart: 4, across: 47 },
  /** Cut lengthwise through the rooms, seen straight on. */
  section: { ...closed, yaw: 0, pitch: 0, cutY: 3, z: 4.15, x: 8.4, across: 11.5 },
} satisfies Record<string, Pose>
