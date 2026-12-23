import type { CopyStand } from '@/lib/cad/states/state-wire'

/** The file that follows an open model: what the model is called, and how its last copy stands. */
export interface ModelCopy extends CopyStand {
  name: string
}
