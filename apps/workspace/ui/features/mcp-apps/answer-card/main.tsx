import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AnswerCardApp } from './AnswerCardApp'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AnswerCardApp />
    </StrictMode>
  )
}
