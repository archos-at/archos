import type { en } from '../../en'
import { agents } from './agents'
import { automation } from './automation'
import { chat } from './chat'
import { docs } from './docs'
import { knowledge } from './knowledge'
import { mail } from './mail'
import { memory } from './memory'
import { model } from './model'
import { office } from './office'
import { person } from './person'
import { projects } from './projects'
import { team } from './team'
import { useCases } from './use-cases'

export const helpPages: typeof en.helpPages = {
  features: { projects, chat, docs, mail, model, knowledge, memory, automation, team, office, person, agents },
  useCases,
}
