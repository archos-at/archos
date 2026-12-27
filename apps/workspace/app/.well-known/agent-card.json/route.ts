import { connection } from 'next/server'
import { agentCardResponse } from '@/lib/a2a/agent-card'

export const GET = async (): Promise<Response> => {
  await connection()
  return agentCardResponse()
}
