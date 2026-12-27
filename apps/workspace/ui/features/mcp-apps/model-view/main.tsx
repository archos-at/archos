import { mountView } from '../host/host-app'
import { ModelView } from './model-view'

mountView({ name: 'model-view', View: ModelView, fullscreen: true })
