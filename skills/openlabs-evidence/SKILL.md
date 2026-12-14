---
name: openlabs-evidence
description: Add a study to the evidence ledger, or back a "no study found" sentence, from PubMed source text. Covers searching PubMed, saving the source text with curl (NCBI E-utilities), writing the ledger entry and the search-log row. Use whenever a post would cite a number or study not yet in research/evidence.md.
license: MIT
related_skills:
  - openlabs-research
  - literature-review
---

# Add evidence

A number can be cited only if it is in `research/evidence.md`. An entry can be
written only from source text saved in `research/sources/`. Load
`literature-review` for search strategy; this skill is the repo procedure.

PubMed's E-utilities are public and need no key. Keep to about 3 requests a
second. Write each URL out in full (`curl -s https://eutils.ncbi.nlm.nih.gov/entrez/eutils/…`),
with no shell variables: a lab running the kit's `agent-run` workflow allows
`curl` only in that exact form.

## Steps

1. **Search.** Run
   `curl -s "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=20&term=<url-encoded query>"`.
   It gives the hit count and the PMIDs. Then get the titles with
   `curl -s "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=<pmid,pmid,…>"`.
   - Screen the titles.
   - Read the abstract of anything that could bear on the claim, including
     studies that would weaken it.
2. **Save the source.** Run
   `curl -s "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&rettype=abstract&retmode=text&id=<PMID>" > research/sources/pmid-<PMID>.txt`.
   - **DOI only:** find its PMID first with `term=<doi>[doi]`. If it has none,
     save the publisher's abstract as `research/sources/doi-<doi with every
     run of characters other than a–z, 0–9 and . replaced by _>.txt`.
   - **Full text:** only when a figure you need is only in the full text.
     Find the PMC id with `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi?dbfrom=pubmed&db=pmc&id=<PMID>`, and
     save the open text as `pmid-<PMID>.pmc.txt`.
3. **Read it.** Write the entry from the saved text, never from memory,
   another post or a press article.
4. **Ledger entry** in `research/evidence.md`:
   ```
   ### Author Year — topic
   - Source: Journal Year. PMID <n>.
   - Population: who, how many.
   - Design: design, comparison, duration.
   - Finding: main result with its interval.
   - Limitation: the main one.
   ```
   - Every number on the Population, Design and Finding lines must appear in
     the saved source.
   - Mark a figure computed from source figures `(derived: a + b)`.
   - A figure from a full text that isn't open can't be checked: leave it out
     and say so in a `- Note:` line.
5. **Search-log row** in `research/search-log.md` for every search, including
   ones that found nothing. A "no study" or "we found no study" sentence in
   any post must match a row there.
6. **Check.** `pnpm exec openlabs check` errors on an entry with no saved
   source, and warns on any number that isn't in it. Fix or mark every
   warning.

## If someone cites a paper you can't find

Say so in the reply draft and ask for the PMID or DOI. Never guess one.
