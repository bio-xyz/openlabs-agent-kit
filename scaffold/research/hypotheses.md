# Hypotheses (stage S1b)

A hypothesis is a proposal to test, not a finding. Formalize each with the
`hypothesis-generation` skill. Every number cited below must be in
`research/evidence.md`.

## Intake: how a hypothesis enters, moves and leaves

New hypotheses come from community comments, new studies, rival explanations
raised in review, failed predictions, and audits. Every one gets a record here
with a status. `pnpm lint:content` checks each record has the fields its
status needs, and only `active` records may be named by S3 claims and S4
protocol posts.

| Status | Means | Required fields |
|--------|-------|-----------------|
| `candidate` | Raised, not yet screened | Source, Hypothesis, Scope |
| `active` | In scope, fully specified; may feed claims and the protocol | Hypothesis, Why plausible, Rival explanations, Discriminating predictions, Operationalization, Would falsify, Prior confidence |
| `parked` | Outside the brief's first question, or needs a clinician or partner | Source, Hypothesis, Reason |
| `retired` | Falsified, merged or dropped | Hypothesis, Reason |

The procedure (raise, screen, activate, test, retire) is the
`openlabs-hypotheses` skill.
