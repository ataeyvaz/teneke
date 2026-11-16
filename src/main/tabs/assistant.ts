/**
 * AI assistant (owner request 2026-11-16: Claude with the owner's own
 * claude.ai account, no API key). Teneke only opens the claude.ai website
 * next to the page, like any other site: the user signs in there
 * themselves, Teneke never touches the sign-in, the password or the
 * conversation, and never types into the site on its own (driving the site
 * automatically could break its terms). Questions about a page are the
 * user's to paste.
 */
export const ASSISTANT_URL = 'https://claude.ai/new'

/** The site the assistant pane shows (its own pages and sign-in stay "the assistant"). */
export function isAssistantUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && (hostname === 'claude.ai' || hostname.endsWith('.claude.ai'))
  } catch {
    return false
  }
}
