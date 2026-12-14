// Fetch evidence from PubMed so ledger entries come from source text, not
// memory. Public NCBI E-utilities, no key needed.
//
//   pnpm evidence:fetch <PMID|doi:10.x/y> ...   save title, journal and
//       abstract to research/sources/, and print them for reading
//   pnpm evidence:fetch --full <PMID> ...      also save the open full text
//       from PubMed Central when there is one (<name>.pmc.txt)
//   pnpm evidence:fetch --search "<query>"     print hit count and the first
//       20 titles, plus a ready-to-fill row for research/search-log.md
//
// A study enters research/evidence.md only after you read what this saves.
import { labRoot } from './lib/kit.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { SOURCES_DIR, sourceFileName } from './lib/sources.js'

const root = labRoot()
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils'

async function eutils(path: string, params: Record<string, string>) {
  const url = `${EUTILS}/${path}?${new URLSearchParams({ db: 'pubmed', ...params })}`
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch(url)
    if (response.ok) return response.text()
    if (response.status !== 429 || attempt === 3) {
      throw new Error(`PubMed ${path} failed (${response.status})`)
    }
    await new Promise((r) => setTimeout(r, 1500 * attempt))
  }
  throw new Error('unreachable')
}

async function search(term: string, retmax = 20) {
  const json = JSON.parse(await eutils('esearch.fcgi', { term, retmax: String(retmax), retmode: 'json' }))
  return json.esearchresult as { count: string; idlist: string[] }
}

async function resolvePmid(id: string): Promise<{ pmid: string; doi?: string }> {
  const raw = id.replace(/^pmid:?\s*/i, '').trim()
  if (/^\d{6,9}$/.test(raw)) return { pmid: raw }
  const doi = raw.replace(/^doi:\s*/i, '')
  const { idlist } = await search(`${doi}[doi]`, 1)
  if (!idlist[0]) throw new Error(`no PubMed record for DOI ${doi}`)
  return { pmid: idlist[0], doi }
}

const args = process.argv.slice(2)
const today = new Date().toISOString().slice(0, 10)

if (args[0] === '--search') {
  const query = args.slice(1).join(' ')
  if (!query) throw new Error('usage: pnpm evidence:fetch --search "<query>"')
  const { count, idlist } = await search(query)
  if (idlist.length > 0) {
    const summary = JSON.parse(await eutils('esummary.fcgi', { id: idlist.join(','), retmode: 'json' }))
    for (const id of summary.result.uids as string[]) {
      const r = summary.result[id]
      console.log(`${id}  ${String(r.pubdate).slice(0, 4)}  ${r.title}`)
    }
  }
  console.log(`\n${count} hits. Search-log row (fill purpose and outcome):`)
  console.log(`| ${today} | <purpose> | PubMed | \`${query}\` | ${count} | <outcome> |`)
} else {
  const full = args[0] === '--full'
  if (full) args.shift()
  if (args.length === 0) throw new Error('usage: pnpm evidence:fetch [--full] <PMID|doi:...> ...')
  await mkdir(resolve(root, SOURCES_DIR), { recursive: true })
  for (const arg of args) {
    const { pmid, doi } = await resolvePmid(arg)
    const abstract = (await eutils('efetch.fcgi', { id: pmid, rettype: 'abstract', retmode: 'text' })).trim()
    const header = [
      `Retrieved ${today} from https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      'Saved by pnpm evidence:fetch. Ledger numbers should appear in this text;',
      'any that come from the full text are marked "(full text)" in the ledger.',
      '',
    ].join('\n')
    const files = [sourceFileName({ pmid }), ...(doi ? [sourceFileName({ doi })] : [])]
    for (const name of files) {
      await writeFile(resolve(root, SOURCES_DIR, name), `${header}\n${abstract}\n`)
    }
    console.log(`=== ${files.map((f) => `${SOURCES_DIR}/${f}`).join(', ')}\n${abstract}\n`)
    if (full) {
      const links = JSON.parse(
        await eutils('elink.fcgi', { dbfrom: 'pubmed', db: 'pmc', id: pmid, retmode: 'json' }),
      )
      const pmcId = (links.linksets?.[0]?.linksetdbs ?? []).find(
        (l: { linkname: string }) => l.linkname === 'pubmed_pmc',
      )?.links?.[0]
      if (!pmcId) {
        console.log(`(no open full text in PubMed Central for PMID ${pmid})\n`)
      } else {
        const xml = await eutils('efetch.fcgi', { db: 'pmc', id: pmcId, retmode: 'xml' })
        const text = xml.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
        const name = sourceFileName({ pmid }).replace(/\.txt$/, '.pmc.txt')
        await writeFile(
          resolve(root, SOURCES_DIR, name),
          `Retrieved ${today} from https://pmc.ncbi.nlm.nih.gov/articles/PMC${pmcId}/ (open full text)\n\n${text}\n`,
        )
        console.log(`=== ${SOURCES_DIR}/${name} (full text, ${text.split(' ').length} words)\n`)
      }
    }
    await new Promise((r) => setTimeout(r, 400))
  }
}
