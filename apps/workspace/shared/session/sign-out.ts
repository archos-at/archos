import { createListeners } from '@/shared/utils/listeners'

const { subscribe, emit } = createListeners()

export const onSignOut = subscribe

export const announceSignOut = emit
