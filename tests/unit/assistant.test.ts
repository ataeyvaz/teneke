import { describe, expect, it } from 'vitest'
import { ASSISTANT_URL, isAssistantUrl } from '../../src/main/tabs/assistant'

describe('assistant', () => {
  it('opens claude.ai over HTTPS; only claude.ai pages count as the assistant', () => {
    expect(ASSISTANT_URL).toBe('https://claude.ai/new')
    expect(isAssistantUrl(ASSISTANT_URL)).toBe(true)
    expect(isAssistantUrl('https://claude.ai/chat/abc')).toBe(true)
    expect(isAssistantUrl('http://claude.ai/')).toBe(false)
    expect(isAssistantUrl('https://claude.ai.evil.example/')).toBe(false)
    expect(isAssistantUrl('https://notclaude.ai/')).toBe(false)
    expect(isAssistantUrl('not a url')).toBe(false)
  })
})
