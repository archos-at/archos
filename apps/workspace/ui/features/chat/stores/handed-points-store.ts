'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { listIssuesOfChat } from '@/lib/project-issues/client'
import type { IssueOfAnswer } from '@/lib/project-issues/wire'
import { useConversationOnServer } from '../conversation-on-server'

interface HandedPointsState {
  byAnswer: Readonly<Record<string, readonly IssueOfAnswer[]>>
}

const useHandedPoints = create<HandedPointsState>()(() => ({ byAnswer: {} }))

const NONE: readonly IssueOfAnswer[] = []

function keep(points: readonly IssueOfAnswer[]): void {
  const byAnswer: Record<string, IssueOfAnswer[]> = {}
  for (const point of points) (byAnswer[point.messageId] ??= []).push(point)
  useHandedPoints.setState((state) => ({ byAnswer: { ...state.byAnswer, ...byAnswer } }))
}

export async function readHandedPoints(projectId: string, conversationId: string): Promise<readonly IssueOfAnswer[]> {
  const points = await listIssuesOfChat(projectId, conversationId)
  keep(points)
  return points
}

export function notePointHandedOver(point: IssueOfAnswer): void {
  const known = useHandedPoints.getState().byAnswer[point.messageId] ?? NONE
  keep([...known.filter((other) => other.id !== point.id), point])
}

/** The points the answers of the open chat became. A chat that cannot be asked about them shows none. */
export function useReadHandedPoints(projectId: string | null | undefined, conversationId: string | null | undefined): void {
  const stored = useConversationOnServer(conversationId)
  useEffect(() => {
    if (!projectId || !conversationId || !stored) return
    readHandedPoints(projectId, conversationId).catch((error: unknown) => console.debug('[chat] could not read the points handed over', error))
  }, [projectId, conversationId, stored])
}

export const usePointsOfAnswer = (messageId: string | null | undefined): readonly IssueOfAnswer[] =>
  useHandedPoints((state) => (messageId ? (state.byAnswer[messageId] ?? NONE) : NONE))
