import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export interface GivenReply {
  reply: string
  reached: 'sent' | 'told' | 'nowhere'
}

interface GivenState {
  given: Readonly<Record<string, GivenReply>>
}

/** The replies given in this tab, so that a card the host draws again is not answered twice. */
export const useGivenReplies = create<GivenState>()(
  persist((): GivenState => ({ given: {} }), {
    name: 'given-replies',
    storage: createJSONStorage(() => sessionStorage),
  })
)

export const keepGiven = (id: string, reply: GivenReply): void => {
  useGivenReplies.setState(({ given }) => ({ given: { ...given, [id]: reply } }))
}
