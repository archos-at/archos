'use client'

import { useEffect } from 'react'
import { noteCadProgramTelemetry } from '@/lib/analytics/cad-program'
import { capturePosthog, capturePosthogException, stopPosthogReplay } from '@/lib/analytics/posthog'
import { stricterTelemetry, type CadTelemetry } from '@/lib/cad/machine-telemetry'
import { isPaletteAtWork, paletteStepOf, type PaletteStep } from '../lib/palette-steps'
import type { Station } from '../lib/station'
import type { CadHostState } from './use-cad-host'

const told = { opened: false, last: null as string | null }

export function resetPaletteJourneyForTests(): void {
  told.opened = false
  told.last = null
}

export class AddonProblem extends Error {
  override name = 'AddonProblem'
}

function tell(step: PaletteStep): void {
  const { event, ...properties } = step
  capturePosthog(event, properties)
  if (step.event === 'cad_palette_problem' && step.reason)
    capturePosthogException(new AddonProblem(step.reason), {
      source: 'cad-addon',
      kind: step.kind,
      reason: step.reason,
      $exception_fingerprint: `cad|addon|${step.reason}`,
    })
}

/** `office`: what the office lets its computers report, null until known; until both are known only failures are told. */
export function usePaletteJourney({ inside, status }: CadHostState, station: Station, office: CadTelemetry | null): void {
  const telemetry = status?.telemetry && office ? stricterTelemetry(status.telemetry, office) : null
  const state = status?.state ?? null
  useEffect(() => {
    if (!inside) return
    noteCadProgramTelemetry(telemetry)
    stopPosthogReplay()
    if (told.opened || state === null || telemetry === null) return
    told.opened = true
    tell({ event: 'cad_palette_opened', state })
  }, [inside, telemetry, state])

  const step = inside ? paletteStepOf(station, status) : null
  const key = step ? JSON.stringify(step) : null
  const atWork = isPaletteAtWork(station)
  useEffect(() => {
    if (!inside) return
    if (key === null) {
      if (atWork) told.last = null
      return
    }
    if (told.last === key) return
    told.last = key
    tell(JSON.parse(key) as PaletteStep)
  }, [inside, key, atWork])
}
