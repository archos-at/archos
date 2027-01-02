import { create } from 'zustand'

/** What the person who asked can do to one subagent of the running answer. */
export interface SubagentControls {
  say: (runId: string, text: string) => void
  stop: (runId: string) => void
}

const useOffered = create<{ controls: SubagentControls | null }>(() => ({ controls: null }))

export const offerSubagentControls = (controls: SubagentControls): (() => void) => {
  useOffered.setState({ controls })
  return () => {
    if (useOffered.getState().controls === controls) useOffered.setState({ controls: null })
  }
}

export const useSubagentControls = (): SubagentControls | null => useOffered((state) => state.controls)
