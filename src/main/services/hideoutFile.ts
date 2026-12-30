// .hideout files: reading what is in one, and fetching one from a link the player pastes.
import { USER_AGENT } from '../../shared/brand'

const MAX_BYTES = 8 * 1024 * 1024

export interface HideoutInfo {
  /** the hideout the layout was made in; the game only imports it there */
  base: string
  music?: string
  decorations: { name: string; count: number }[]
  total: number
}

/** Reads a layout, or says why it isn't one. */
export function parseHideout(data: Buffer): HideoutInfo {
  if (!data.length) throw new Error('The file is empty')
  if (data.length > MAX_BYTES) throw new Error('That file is too big to be a hideout')
  if (data[0] === 0x50 && data[1] === 0x4b) throw new Error('That is a ZIP file. Unpack it and drop the .hideout file inside here')
  // Path of Exile 1's first layout files, from before the game wrote JSON
  if ((data[0] === 0xff && data[1] === 0xfe) || data[1] === 0) throw new Error('That is an old Path of Exile 1 layout, which this game cannot read')
  const text = data.toString('utf8').replace(/^\uFEFF/, '')
  let j: { hideout_name?: unknown; hideout_hash?: unknown; music_name?: unknown; doodads?: unknown }
  try {
    j = JSON.parse(text)
  } catch {
    throw new Error('That is not a hideout file')
  }
  if (!j || typeof j !== 'object' || typeof j.hideout_name !== 'string' || typeof j.hideout_hash !== 'number' || !j.doodads || typeof j.doodads !== 'object') throw new Error('That is not a hideout file')
  // The game repeats a decoration's name for every copy of it, and JSON.parse keeps only the last,
  // so the copies are counted in the text itself.
  const count = new Map<string, number>()
  for (const m of text.matchAll(/("(?:[^"\\]|\\.)*")\s*:\s*\{\s*"hash"\s*:/g)) {
    const name = JSON.parse(m[1]) as string
    count.set(name, (count.get(name) ?? 0) + 1)
  }
  const decorations = [...count].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return {
    base: j.hideout_name,
    music: typeof j.music_name === 'string' ? j.music_name : undefined,
    decorations,
    total: decorations.reduce((n, d) => n + d.count, 0)
  }
}

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The file name the site gives the download, if any. */
function sentName(header: string | null): string | null {
  if (!header) return null
  const star = /filename\*\s*=\s*[\w-]*'[^']*'([^;]+)/i.exec(header)
  if (star) return decode(star[1].trim())
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header)
  return plain ? (plain[1] ?? plain[2]).trim() : null
}

/** The part of a link that names the hideout: its last words, not "download" or a number. */
function linkName(url: URL): string | null {
  const parts = url.pathname.split('/').map(decode).filter((p) => /[^\W\d_]/.test(p) && !/^(download|hideouts?|show|view|title|export)$/i.test(p))
  return parts.pop()?.replace(/\.hideout$/i, '').replace(/[-_]+/g, ' ').trim() || null
}

/**
 * The download link of the hideout a page shows. A page can also link to other hideouts, so a link
 * has to carry the page's own number or name, unless it is the page's only download link.
 */
export function findDownload(html: string, page: URL): URL | null {
  const site = page.hostname.replace(/^www\./, '')
  const links = new Map<string, URL>()
  for (const m of html.matchAll(/\s(?:href|action|data-url|data-href|hx-get)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const raw = (m[1] ?? m[2]).replace(/&amp;/g, '&').trim()
    let u: URL
    try {
      u = new URL(raw, page)
    } catch {
      continue
    }
    u.hash = ''
    if (u.protocol !== page.protocol || u.href === page.href) continue
    const file = /\.hideout$/i.test(decode(u.pathname))
    // a "download" link has to be the site's own; a .hideout file may sit on its storage host
    if (file || (u.hostname.replace(/^www\./, '') === site && /download/i.test(u.pathname + u.search))) links.set(u.href, u)
  }
  const all = [...links.values()]
  const parts = page.pathname.split('/').map(decode).filter(Boolean)
  const ids = parts.filter((p) => /^\d+$/.test(p) || /^[0-9a-f-]{16,}$/i.test(p))
  const keys = ids.length ? ids : parts.filter((p) => /[-\d]/.test(p))
  const own = all.filter((u) => {
    const words = [...decode(u.pathname).split(/[/.]/), ...u.searchParams.values()]
    return keys.some((k) => words.includes(k))
  })
  return own[0] ?? (all.length === 1 ? all[0] : null)
}

async function get(url: URL): Promise<{ data: Buffer; res: Response }> {
  let res: Response
  try {
    res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20000) })
  } catch (e) {
    throw new Error((e as Error).name === 'TimeoutError' ? `${url.hostname} took too long to answer` : `Couldn't reach ${url.hostname}`)
  }
  if (!res.ok) {
    const why = res.status === 404 ? 'has no such page' : [401, 403].includes(res.status) ? 'turned the app away' : res.status === 429 ? 'asks for a pause between downloads' : `answered with error ${res.status}`
    throw new Error(`${url.hostname} ${why}. Press Download on the site instead; the app picks the file up from Downloads`)
  }
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('That file is too big to be a hideout')
  return { data: Buffer.from(await res.arrayBuffer()), res }
}

/** Fetches the one hideout a link leads to: the file itself, or the page that offers it. */
export async function fetchHideout(raw: string): Promise<{ name: string; data: Buffer }> {
  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`)
  } catch {
    throw new Error('That is not a web link')
  }
  if (url.protocol !== 'https:') throw new Error('Only https links work')
  let { data, res } = await get(url)
  const isPage = (r: Response, d: Buffer): boolean => /html/i.test(r.headers.get('content-type') ?? '') || /^\s*<(!doctype|html)/i.test(d.subarray(0, 200).toString('utf8'))
  if (isPage(res, data)) {
    const link = findDownload(data.toString('utf8'), new URL(res.url || url))
    if (!link) throw new Error("Couldn't find a hideout download on that page. Copy the link of its Download button, or press Download and the app picks the file up from Downloads")
    ;({ data, res } = await get(link))
    if (isPage(res, data)) throw new Error('The site answered with a page instead of the file; it may want you to sign in. Press Download on the site and the app picks the file up from Downloads')
  }
  const info = parseHideout(data)
  const sent = sentName(res.headers.get('content-disposition'))
  return { name: sent || linkName(url) || info.base, data }
}
