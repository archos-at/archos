import type { StateCreator } from 'zustand'
import type { ChatStore, PendingInteraction } from '../types'

/** Answers the question the chat waits on, or the one named. */
export type RespondToInteraction = (response: string, to?: PendingInteraction) => void

export type InteractionSlice = {
  pendingInteraction: PendingInteraction | null
  respondToInteractionFn: RespondToInteraction | null
  setRespondToInteractionFn: (fn: RespondToInteraction | null) => void
  filesToAttach: readonly File[]
  attachFiles: (files: readonly File[]) => void
  /** Files taken for upload that the chat does not list yet. */
  filesOnTheirWay: boolean
  setFilesOnTheirWay: (onTheirWay: boolean) => void
}

export const initialInteractionState = {
  pendingInteraction: null as PendingInteraction | null,
  respondToInteractionFn: null as RespondToInteraction | null,
  filesToAttach: [] as readonly File[],
  filesOnTheirWay: false,
}

export const createInteractionSlice: StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  InteractionSlice
> = (set) => ({
  ...initialInteractionState,

  setRespondToInteractionFn: (fn) => {
    set({ respondToInteractionFn: fn }, false, 'setRespondToInteractionFn')
  },
  attachFiles: (files) => set({ filesToAttach: files }, false, 'attachFiles'),
  setFilesOnTheirWay: (onTheirWay) => set({ filesOnTheirWay: onTheirWay }, false, 'setFilesOnTheirWay'),
})
