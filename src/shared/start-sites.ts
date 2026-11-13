/**
 * Built-in sites of the start page, by category. The owner approved this list
 * on 2026-11-13: global, good-quality sites only (no local clickbait). Types
 * and constants only (the preload and the main process both bundle this file).
 */

export interface StartSite {
  /** Stable id; also the name of the bundled icon file (resources/start-icons). */
  id: string
  name: string
  url: string
}

export interface StartCategory {
  id: string
  name: string
  sites: readonly StartSite[]
}

export const START_CATEGORIES = [
  {
    id: 'news',
    name: 'Haber',
    sites: [
      { id: 'bbc-news', name: 'BBC News', url: 'https://www.bbc.com/news' },
      { id: 'reuters', name: 'Reuters', url: 'https://www.reuters.com/' },
      { id: 'ap-news', name: 'AP News', url: 'https://apnews.com/' }
    ]
  },
  {
    id: 'economy',
    name: 'Ekonomi',
    sites: [
      { id: 'bloomberg', name: 'Bloomberg', url: 'https://www.bloomberg.com/' },
      { id: 'financial-times', name: 'Financial Times', url: 'https://www.ft.com/' },
      { id: 'tradingview', name: 'TradingView', url: 'https://www.tradingview.com/' }
    ]
  },
  {
    id: 'sports',
    name: 'Spor',
    sites: [
      { id: 'espn', name: 'ESPN', url: 'https://www.espn.com/' },
      { id: 'bbc-sport', name: 'BBC Sport', url: 'https://www.bbc.com/sport' },
      { id: 'fotmob', name: 'FotMob', url: 'https://www.fotmob.com/' }
    ]
  },
  {
    id: 'health',
    name: 'Sağlık',
    sites: [
      { id: 'mayo-clinic', name: 'Mayo Clinic', url: 'https://www.mayoclinic.org/' },
      { id: 'who', name: 'WHO', url: 'https://www.who.int/' },
      { id: 'nhs', name: 'NHS', url: 'https://www.nhs.uk/' }
    ]
  },
  {
    id: 'tools',
    name: 'Araçlar',
    sites: [
      { id: 'deepl', name: 'DeepL', url: 'https://www.deepl.com/translator' },
      { id: 'ilovepdf', name: 'iLovePDF', url: 'https://www.ilovepdf.com/' },
      { id: 'photopea', name: 'Photopea', url: 'https://www.photopea.com/' },
      { id: 'wikipedia', name: 'Wikipedia', url: 'https://www.wikipedia.org/' }
    ]
  },
  {
    id: 'ai',
    name: 'Yapay zekâ',
    sites: [
      { id: 'claude', name: 'Claude', url: 'https://claude.ai/' },
      { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
      { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/' },
      { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/' }
    ]
  },
  {
    id: 'developer',
    name: 'Geliştirici',
    sites: [
      { id: 'github', name: 'GitHub', url: 'https://github.com/' },
      { id: 'stack-overflow', name: 'Stack Overflow', url: 'https://stackoverflow.com/' },
      { id: 'mdn', name: 'MDN', url: 'https://developer.mozilla.org/' }
    ]
  },
  {
    id: 'video',
    name: 'Video',
    sites: [
      { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/' },
      { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/' },
      { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv/' }
    ]
  },
  {
    id: 'games',
    name: 'Oyun',
    sites: [
      { id: 'lichess', name: 'Lichess', url: 'https://lichess.org/' },
      { id: 'steam', name: 'Steam', url: 'https://store.steampowered.com/' }
    ]
  },
  {
    id: 'shopping',
    name: 'Alışveriş',
    sites: [
      { id: 'amazon', name: 'Amazon', url: 'https://www.amazon.com/' },
      { id: 'ebay', name: 'eBay', url: 'https://www.ebay.com/' },
      { id: 'etsy', name: 'Etsy', url: 'https://www.etsy.com/' }
    ]
  },
  {
    id: 'social',
    name: 'Sosyal medya',
    sites: [
      { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/' },
      { id: 'x', name: 'X', url: 'https://x.com/' },
      { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/' },
      { id: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/' },
      { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com/' },
      { id: 'whatsapp', name: 'WhatsApp Web', url: 'https://web.whatsapp.com/' }
    ]
  },
  {
    id: 'mail',
    name: 'E-posta',
    sites: [
      { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/' },
      { id: 'outlook', name: 'Outlook', url: 'https://outlook.live.com/' },
      { id: 'proton-mail', name: 'Proton Mail', url: 'https://mail.proton.me/' }
    ]
  },
  {
    id: 'maps',
    name: 'Harita ve hava',
    sites: [
      { id: 'google-maps', name: 'Google Maps', url: 'https://www.google.com/maps' },
      { id: 'openstreetmap', name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/' },
      { id: 'windy', name: 'Windy', url: 'https://www.windy.com/' }
    ]
  },
  {
    id: 'cloud',
    name: 'Bulut',
    sites: [
      { id: 'google-drive', name: 'Google Drive', url: 'https://drive.google.com/' },
      { id: 'onedrive', name: 'OneDrive', url: 'https://onedrive.live.com/' }
    ]
  },
  {
    id: 'learning',
    name: 'Öğrenme',
    sites: [
      { id: 'khan-academy', name: 'Khan Academy', url: 'https://www.khanacademy.org/' },
      { id: 'coursera', name: 'Coursera', url: 'https://www.coursera.org/' }
    ]
  },
  {
    id: 'music',
    name: 'Müzik',
    sites: [{ id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/' }]
  }
] as const satisfies readonly StartCategory[]

export type StartCategoryId = (typeof START_CATEGORIES)[number]['id']

/** Id of the category holding the sites the user added. */
export const CUSTOM_CATEGORY_ID = 'custom'

/** "Sık kullanılanlar" shows at most this many pinned sites. */
export const MAX_PINNED_SITES = 8
/** Upper bound for the sites the user adds to the start page. */
export const MAX_CUSTOM_SITES = 50
/** Longest name of a site the user adds. */
export const MAX_SITE_NAME_LENGTH = 40

/** Pinned when the user has not changed anything yet. */
export const DEFAULT_PINNED_SITES: readonly string[] = [
  'https://www.youtube.com/',
  'https://www.wikipedia.org/',
  'https://github.com/',
  'https://claude.ai/',
  'https://mail.google.com/',
  'https://www.google.com/maps',
  'https://www.bbc.com/news',
  'https://www.deepl.com/translator'
]
