/**
 * Dual search comparison report (DuckDuckGo vs Google). Plain data: built in
 * the main process from the two result pages, shown by the report page.
 * Everything in it that came from a web page (titles, addresses) is untrusted
 * text and is only ever rendered as text.
 */

export type EngineId = 'left' | 'right'

/** Why an engine's page could or could not be read. */
export type ReadStatus =
  | 'ok'
  /** The engine showed a "are you a robot?" (CAPTCHA) page instead of results. */
  | 'captcha'
  /** The page loaded but no results were recognised (layout changed?). */
  | 'unreadable'
  /** The pane was not showing this engine's results any more. */
  | 'not-search'

export interface ResultEntry {
  /** 1-based position among this engine's non-sponsored results. */
  rank: number
  title: string
  /** Normalised address used for matching (no tracking parameters). */
  url: string
  /** Site shown to the user, e.g. "trendyol.com". */
  site: string
}

export interface EngineReport {
  engine: EngineId
  /** "DuckDuckGo" / "Google". */
  name: string
  /** Address of the result page that was read. */
  pageUrl: string
  status: ReadStatus
  results: ResultEntry[]
  ads: {
    count: number
    /** Sites of the sponsored results, in page order. */
    sites: string[]
    /** Position (1-based, among all entries) of the first non-sponsored result, or null. */
    firstOrganicPosition: number | null
  }
  privacy: {
    /** Requests the page made (resources it loaded), as the page itself recorded them. */
    requestCount: number
    /** Other sites the page connected to (approximate site grouping). */
    thirdPartySites: string[]
    /** Cookies held for the engine's own site. */
    firstPartyCookies: number
    /** Cookies held for the other sites the page connected to. */
    thirdPartyCookies: number
  }
  speed: {
    /** Time until something was first drawn (ms), if known. */
    firstPaintMs: number | null
    /** Time until the document was parsed (ms), if known. */
    domReadyMs: number | null
    /** Time until the page finished loading (ms), if known. */
    loadMs: number | null
  }
}

export interface CommonResult {
  url: string
  site: string
  title: string
  leftRank: number
  rightRank: number
}

export interface CompareReport {
  query: string
  /** ISO time the report was made. */
  createdAt: string
  left: EngineReport
  right: EngineReport
  common: CommonResult[]
  onlyLeft: ResultEntry[]
  onlyRight: ResultEntry[]
  /** Share of results both engines returned (0..100), over the smaller list. */
  overlapPercent: number
  /**
   * Possible reasons for the differences, in plain Turkish. General knowledge
   * about the engines, never a claim about their secret ranking.
   */
  possibleReasons: string[]
}
