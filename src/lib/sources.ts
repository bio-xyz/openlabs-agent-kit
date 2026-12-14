// Saved copies of every evidence source, so ledger entries can be checked
// against the text they were taken from (research/sources/).

export const SOURCES_DIR = 'research/sources'

/** File name for a cited identifier: "PMID 123" or "doi:10.x/y". */
export function sourceFileName(id: { pmid?: string; doi?: string }): string {
  if (id.pmid) return `pmid-${id.pmid}.txt`
  if (id.doi) return `doi-${id.doi.toLowerCase().replace(/[^a-z0-9.]+/g, '_')}.txt`
  throw new Error('source needs a PMID or DOI')
}

/** The identifier a ledger "- Source:" line cites (PMID preferred). */
export function sourceIdFromLine(line: string): { pmid?: string; doi?: string } {
  const pmid = line.match(/PMID:?\s*(\d{6,9})/i)?.[1]
  if (pmid) return { pmid }
  const doi = line.match(/\b(10\.\d{4,9}\/[^\s,;)\]]+[^\s,;)\].])/i)?.[1]
  return doi ? { doi } : {}
}

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** Adds digit forms after number words ("Seventy-three" → "Seventy-three 73"). */
export function withNumberWords(text: string): string {
  const pattern = new RegExp(
    `\\b(?:(${TENS.slice(2).join('|')})(?:[-\\s](${UNITS.slice(1, 10).join('|')}))?|(${UNITS.join('|')}))\\b`,
    'gi',
  )
  return text.replace(pattern, (word, tens?: string, unit?: string, single?: string) => {
    const n = single
      ? UNITS.indexOf(single.toLowerCase())
      : TENS.indexOf(tens!.toLowerCase()) * 10 + (unit ? UNITS.indexOf(unit.toLowerCase()) : 0)
    return `${word} ${n}`
  })
}
