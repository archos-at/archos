'use client'

import { useMemo, useState } from 'react'

import { useLocale } from '@/i18n'

import { roomStamps, type RoomStamp } from '../lib/room-stamps'
import { useBimRoomSchedule } from './use-bim-model-queries'

/** The Raumbuch's rooms as stamps, asked for the first time the Grundriss opens and kept after. */
export function useRoomStamps(modelId: string | null, planar: boolean): readonly RoomStamp[] {
  const { locale } = useLocale()
  const [asked, setAsked] = useState(planar)
  if (planar && !asked) setAsked(true)
  const schedule = useBimRoomSchedule(asked ? modelId : null)
  return useMemo(() => roomStamps(schedule.data?.schedule ?? null, locale), [schedule.data, locale])
}
