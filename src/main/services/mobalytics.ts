// Mobalytics PoE2 build pages -> .build files.
//
// The page's "Download Build File" button asks Mobalytics' public GraphQL API for one Build
// Planner file per build variant (stage). That API answers plain, honestly identified requests,
// so we ask it directly (approach credited to PoB Redux, github.com/pobredux/pob-redux, MIT).
// The HTML pages themselves sit behind a Cloudflare check and are never fetched.
import type { BuildFile } from '../../shared/types'
import { USER_AGENT } from '../../shared/brand'

const UA = USER_AGENT
const API = 'https://mobalytics.gg/api/poe-2/v1/graphql/query'

const BY_SLUG =
  'query Poe2CompanionDocumentBySlug($input: Poe2UserGeneratedDocumentInputBySlug!) { poe2 { documents { userGeneratedDocumentBySlug(input: $input) { error errorMessage data { id data { buildVariants { values { id } } } } } } } }'
const EXPORT =
  'query Poe2CompanionBuildExport($input: Poe2UserGeneratedDocumentInputById!, $variantId: String!) { poe2 { documents { userGeneratedDocumentById(input: $input) { error errorMessage data { exportToGame(variantId: $variantId) } } } } }'

interface DocResult<T> {
  error?: unknown
  errorMessage?: string | null
  data?: T
}

/** "https://mobalytics.gg/poe-2/builds/<slug>" -> slug */
export function mobalyticsSlug(url: URL): string {
  const m = url.pathname.match(/^\/poe-2\/builds\/([a-z0-9-]+)\/?$/i)
  if (!m) throw new Error('Paste a Mobalytics PoE2 build link (mobalytics.gg/poe-2/builds/…).')
  return m[1]
}

async function query<T>(slug: string, op: string, q: string, variables: unknown): Promise<T> {
  const res = await fetch(API, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      accept: 'application/json',
      'content-type': 'application/json',
      origin: 'https://mobalytics.gg',
      referer: `https://mobalytics.gg/poe-2/builds/${slug}`
    },
    body: JSON.stringify({ operationName: op, variables, query: q })
  })
  if (!res.ok) throw new Error(`Mobalytics answered HTTP ${res.status}`)
  const body = (await res.json()) as { data?: unknown; errors?: { message?: string }[] }
  if (body.errors?.length) throw new Error(`Mobalytics: ${body.errors[0].message ?? 'query failed'}`)
  return body.data as T
}

function docOf<T>(r: DocResult<T> | undefined): T {
  if (!r) throw new Error('Mobalytics returned nothing for that build')
  if (r.error || r.errorMessage) throw new Error(`Mobalytics: ${r.errorMessage ?? 'build not found'}`)
  if (!r.data) throw new Error('Mobalytics has no build at that link')
  return r.data
}

export async function fetchMobalyticsBuilds(url: URL): Promise<BuildFile[]> {
  const slug = mobalyticsSlug(url)
  type Doc = { id: string; data?: { buildVariants?: { values?: { id: string }[] } } }
  const a = await query<{ poe2: { documents: { userGeneratedDocumentBySlug: DocResult<Doc> } } }>(slug, 'Poe2CompanionDocumentBySlug', BY_SLUG, {
    input: { slug, type: 'builds' }
  })
  const doc = docOf(a?.poe2?.documents?.userGeneratedDocumentBySlug)
  const variants = doc.data?.buildVariants?.values ?? []
  if (!variants.length) throw new Error('That Mobalytics build has no Build Planner stages to download')

  const link = `https://mobalytics.gg/poe-2/builds/${slug}`
  const builds: BuildFile[] = []
  for (const v of variants) {
    const b = await query<{ poe2: { documents: { userGeneratedDocumentById: DocResult<{ exportToGame?: string | BuildFile }> } } }>(
      slug,
      'Poe2CompanionBuildExport',
      EXPORT,
      { input: { id: doc.id }, variantId: v.id }
    )
    const exp = docOf(b?.poe2?.documents?.userGeneratedDocumentById).exportToGame
    if (!exp) continue
    const build = (typeof exp === 'string' ? JSON.parse(exp) : exp) as BuildFile
    build.link ??= link
    builds.push(build)
  }
  if (!builds.length) throw new Error('Mobalytics returned no build files for that page')
  return builds
}
