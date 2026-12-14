---
name: openlabs-evidence
description: Add a study to the evidence ledger, or back a "no study found" sentence, from PubMed source text. Covers searching PubMed and saving the source text with `openlabs pubmed` (NCBI E-utilities), writing the ledger entry and the search-log row. Use whenever a post would cite a number or study not yet in research/evidence.md.
license: MIT
related_skills:
  - openlabs-research
  - literature-review
---

# Add evidence

A number can be cited only if it is in `research/evidence.md`. An entry can be
written only from source text saved in `research/sources/`. Load
`literature-review` for search strategy; this skill is the repo procedure.

`openlabs pubmed` talks to PubMed's E-utilities (public, no key, paced to
NCBI's limit) and writes only under `research/sources/`. Use it rather than
`curl`: a lab running the kit's `agent-run` workflow gives the agent no other
network.

## Steps

1. **Search.** `pnpm exec openlabs pubmed search '<query>' [max]` gives the
   hit count, then PMID, title, journal and year (at most 100; default 20).
   - Screen the titles.
   - Read the abstract of anything that could bear on the claim, including
     studies that would weaken it.
2. **Save the source.** `pnpm exec openlabs pubmed fetch <PMID>` saves the
   abstract as `research/sources/pmid-<PMID>.txt`. It never overwrites a
   saved source.
   - **DOI only:** find its PMID with `pubmed search '<doi>[doi]'`. If it has
     none, save the publisher's abstract (from text a human or OpenLabs gave
     you) as `research/sources/doi-<doi with every run of characters other
     than a–z, 0–9 and . replaced by _>.txt`.
   - **Full text:** only when a figure you need is only in the full text.
     `pubmed fetch <PMID> --pmc` saves the open text from PMC as
     `pmid-<PMID>.pmc.txt`, or says there is none.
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
