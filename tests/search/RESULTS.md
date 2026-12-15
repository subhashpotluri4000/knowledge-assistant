# Search quality check: Phase 2 (2026-12-15)

**Setup.** The 4 sample PDFs were read and cut exactly like the app does (repeated header/footer
lines removed, ~700-character passages that never cross a page), giving 18 passages. Each passage
and each question in `retrieval_cases.json` (14 everyday questions + 4 exact-term questions) was
turned into a meaning vector by the **real** Supabase `gte-small` model. Then the **real**
`public.hybrid_search` SQL function ran each question as a temporary test user, in a transaction
that was rolled back afterwards. The score is whether the right **document + page** came first.

## Results (18 questions)

| Keyword weight (meaning = 1.0) | Right page 1st | Right page in top 3 |
|---|---|---|
| 1.0 (equal) | 15 | 18 |
| 0.7 | 16 | 18 |
| 0.5 | 16 | 18 |
| **0.3 (chosen)** | **17** | **18** |
| 0.0 (meaning only) | 17 | 18 |

On the first 14 questions alone: keyword-only got 11/14 first, meaning-only 14/14, equal-weight
hybrid 12/14.

**Why keep keywords at all?** On these clean, well-written samples the meaning model already does
almost everything. Real company documents have codes, names and numbers ("LUM-12345", an extension
number, a policy ID) that meaning models handle badly, and keyword search catches those. At 0.3,
keywords break ties without dragging good meaning matches down.

**The one miss:** "Rs 8,000 per round" ranks the right page 3rd. Very common words ("per", "Rs")
match many passages and the meaning of a bare price is vague. It is still in the top 3, which is
what Phase 3 sends to the AI.

**Caveat.** 18 questions over 18 passages is a small, friendly test. Phase 5 adds the full
30-question eval (including questions whose answers are *not* in the documents) and runs it
against the live system on every change.

## Speed and limits measured

- Embedding one ~600-character passage: ~0.75 s compute on average, up to ~1.4 s on a cold start.
  Supabase allows 2 s per call, so `index-document` embeds until 0.5 s have been used (usually
  1-2 passages) and the app keeps calling with a cursor. Calls that hit the limit (HTTP 546) are
  retried automatically and every write is an upsert, so retries are safe.
- Embedding a short question: ~0.17 s warm.
