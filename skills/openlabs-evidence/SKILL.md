---
name: openlabs-evidence
description: Add a study to the evidence ledger, or back a "no study found" sentence, from PubMed source text. Covers searching, saving the source with pnpm evidence:fetch, writing the ledger entry and the search-log row. Use whenever a post would cite a number or study not yet in research/evidence.md.
license: MIT
related_skills:
  - openlabs-research
  - literature-review
---

# Add evidence

A number can be cited only if it is in `research/evidence.md`, and an entry can
be written only from source text saved in `research/sources/`. Load
`literature-review` for search strategy; this skill is the repo procedure.

## Steps

1. **Search.** `pnpm evidence:fetch --search "<PubMed query>"` prints the hit
   count, the first 20 titles and a search-log row to fill in. Screen titles;
   read the abstract of anything that could bear on the claim, including
   studies that would weaken it. To pressure-test a gap claim, also ask
   `@bios` with a ping (`content/bios-pings/`, see AGENTS.md); treat its
   answer as leads to check here, not as evidence.
2. **Save the source.** `pnpm evidence:fetch <PMID>` (or `doi:<doi>`) saves the
   abstract to `research/sources/pmid-<n>.txt`. Add `--full` when a figure you
   need is only in the full text; it saves the open PubMed Central text as
   `pmid-<n>.pmc.txt` when there is one. Save full text only when a ledger
   figure needs it.
3. **Read it.** Write the entry from the saved text, not from memory, another
   post or a press article.
4. **Ledger entry** in `research/evidence.md`:
   ```
   ### Author Year — topic
   - Source: Journal Year. PMID <n>.
   - Population: who, how many.
   - Design: design, comparison, duration.
   - Finding: main result with its interval.
   - Limitation: the main one.
   ```
   Every number on the Population, Design and Finding lines must appear in the
   saved source. Mark a figure computed from source figures `(derived: a + b)`.
   A figure from a full text that is not open cannot be checked: leave it out
   and say so in a `- Note:` line.
5. **Search-log row** in `research/search-log.md` for every search, including
   ones that found nothing. A "no study" or "we found no study" sentence in any
   post must match a row here.
6. **Check.** `pnpm lint:content` errors on an entry with no saved source and
   warns on any number not in it. Fix or mark every warning.

## If someone cites a paper you cannot find

Say so in the reply draft and ask for the PMID or DOI. Never guess one.
