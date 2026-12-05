import { createOpenAI } from '@ai-sdk/openai'

// key lives in OPEN_AI_KEY, not the SDK's default name
export const openai = createOpenAI({ apiKey: process.env.OPEN_AI_KEY })

export const CHAT_MODEL = process.env.CHAT_MODEL ?? 'gpt-4.1-mini'
export const EMBEDDING_MODEL = 'text-embedding-3-small'
