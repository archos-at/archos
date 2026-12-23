import type { ModelCopyStanding } from '@/lib/cad/states/state-wire'

/** The file that follows an open model: what the model is called, and how its copy stands. */
export interface ModelCopy {
  name: string
  standing: ModelCopyStanding
}
