import { createRoot } from 'react-dom/client'
import { FirstCheckDemo } from './demo'

const place = document.getElementById('demo')
if (place) createRoot(place).render(<FirstCheckDemo />)
