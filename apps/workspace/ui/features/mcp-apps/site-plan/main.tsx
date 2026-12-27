import { mountView } from '../host/host-app'
import { SitePlanView } from './site-plan-view'

mountView({ name: 'site-plan', View: SitePlanView, fullscreen: true })
