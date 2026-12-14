// PubMed for the evidence ledger, through NCBI E-utilities (public, no key).
//
//   openlabs pubmed search '<query>' [max]   hit count, then PMID, title, journal, year
//   openlabs pubmed fetch <pmid> [--pmc]     save the abstract (or, with --pmc, the open
//                                            full text) to research/sources/pmid-<pmid>[.pmc].txt
//
// It talks only to eutils.ncbi.nlm.nih.gov and writes only under
// research/sources/, so an agent can be given this instead of curl and a
// shell. Prints JSON; on failure {error, ...} and exit 1.
import { access, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { labRoot } from './lib/kit.js'

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'
let last = 0

async function eutils(endpoint: string, params: Record<string, string>): Promise<string> {
  const wait = last + 400 - Date.now() // NCBI asks for at most 3 requests a second
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  last = Date.now()
  const url = `${EUTILS}${endpoint}?${new URLSearchParams({ ...params, tool: 'openlabs-agent-kit' })}`
  const response = await fetch(url, { redirect: 'error' })
  const text = await response.text()
  if (!response.ok) throw Object.assign(new Error(`${endpoint} failed (${response.status})`), { report: { error: 'http_error', status: response.status } })
  return text
}

const fail = (message: string, report: Record<string, unknown>) => Object.assign(new Error(message), { report: { ...report, message } })

async function search(query: string | undefined, max = '20') {
  if (!query || query.length > 2000) throw fail('usage: openlabs pubmed search <query> [max]', { error: 'usage' })
  const retmax = String(Math.min(Math.max(Number.parseInt(max, 10) || 20, 1), 100))
  const found = JSON.parse(await eutils('esearch.fcgi', { db: 'pubmed', retmode: 'json', retmax, term: query })).esearchresult
  const ids: string[] = found?.idlist ?? []
  if (!ids.length) return { query, count: Number(found?.count ?? 0), results: [] }
  const summary = JSON.parse(await eutils('esummary.fcgi', { db: 'pubmed', retmode: 'json', id: ids.join(',') })).result
  return {
    query,
    count: Number(found.count),
    results: ids.map((pmid) => ({
      pmid,
      title: summary?.[pmid]?.title,
      journal: summary?.[pmid]?.source,
      year: String(summary?.[pmid]?.pubdate ?? '').slice(0, 4),
    })),
  }
}

async function fetchSource(pmid: string | undefined, pmc: boolean) {
  if (!pmid || !/^\d{1,9}$/.test(pmid)) throw fail('usage: openlabs pubmed fetch <pmid> [--pmc]', { error: 'usage' })
  const file = `research/sources/pmid-${pmid}${pmc ? '.pmc' : ''}.txt`
  const path = resolve(labRoot(), file)
  if (await access(path).then(() => true, () => false)) return { file, saved: false, reason: 'already saved' }
  let text: string
  if (pmc) {
    const links = JSON.parse(await eutils('elink.fcgi', { dbfrom: 'pubmed', db: 'pmc', id: pmid, retmode: 'json' }))
    const pmcId = links?.linksets?.[0]?.linksetdbs?.find((l: any) => l.linkname === 'pubmed_pmc')?.links?.[0]
    if (!pmcId) throw fail(`PMID ${pmid} has no open full text in PMC`, { error: 'no_pmc', pmid })
    const xml = await eutils('efetch.fcgi', { db: 'pmc', id: String(pmcId), retmode: 'xml' })
    const part = (tag: string) => xml.match(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`))?.[0] ?? ''
    text = [`PMID ${pmid}, PMC${pmcId}`, part('article-title'), part('abstract'), part('body')]
      .join('\n\n')
      .replace(/<xref[\s\S]*?<\/xref>/g, '')
      .replace(/<\/(p|title|sec|caption|tr|article-title)>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/\n{3,}/g, '\n\n')
  } else {
    text = await eutils('efetch.fcgi', { db: 'pubmed', id: pmid, rettype: 'abstract', retmode: 'text' })
  }
  if (!text.trim()) throw fail(`PubMed returned nothing for PMID ${pmid}`, { error: 'empty', pmid })
  await mkdir(resolve(labRoot(), 'research/sources'), { recursive: true })
  await writeFile(path, text.trim() + '\n')
  return { file, saved: true, bytes: Buffer.byteLength(text) }
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'search') print(await search(args[0], args[1]))
  else if (command === 'fetch') print(await fetchSource(args.find((a) => !a.startsWith('--')), args.includes('--pmc')))
  else throw fail('usage: openlabs pubmed search <query> [max] | fetch <pmid> [--pmc]', { error: 'usage' })
} catch (error) {
  print((error as any).report ?? { error: 'failed', message: (error as Error).message })
  process.exit(1)
}
