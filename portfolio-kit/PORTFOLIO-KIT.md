# Archivist: portfolio kit

Everything the portfolio site needs for this project is in this folder. Read this file first.

## Timeline card (use exactly)
- **Title:** Archivist
- **One line:** Ask your company documents anything: cited answers with the exact page, an honest "not found", and AI actions that wait for your approval.
- **Stack:** React · Supabase (pgvector + full-text search) · Gemini · Vercel
- **Status:** Live · 30/30 evals
- **Live link:** https://knowledge-assistant-virid.vercel.app
- **GitHub link:** https://github.com/subhashpotluri4000/knowledge-assistant
- **Accent colour for this clip:** brass `#8C6A2F`

Optional extra facts if a line of detail is wanted (pick at most one; the site must stay short):
- 30/30 on an automatic eval suite (answers, honest refusals, approvals, security tricks), about 2 s per answer
- Hybrid search (keywords + meaning) finds the right page first 17/18 times
- Per-user data isolation tested with 79 database security checks

## Files
| File | Use |
|---|---|
| `archivist-demo.mp4` (0.3 MB, 1280×760, 28 s, no sound) | Best for the site: the demo video for the clip or its pop-up panel. Use `muted playsinline loop`, load lazily. |
| `archivist-poster.webp` (640×380, 10 KB) | Poster/thumbnail for the video or the card. |
| `archivist-1-cited-answer.webp` / `.png` | Reel screenshot 1: a question answered with page citations. |
| `archivist-2-approval.webp` / `.png` | Reel screenshot 2: an AI-proposed task waiting for Approve / Reject. |
| `archivist-3-evals-30-of-30.webp` / `.png` | Reel screenshot 3: the eval results, 30 of 30 passed. |
| `archivist-demo.gif` (5.4 MB) | For the GitHub README only. Too heavy for the portfolio; use the MP4. |
| `archivist-icon.svg` | The app's small logo (card-catalogue drawer) if the card shows an icon. |
| `interview-how-it-works.md` | 60-second pitch and interview Q&A. Not for the site; for the user. |

Use the `.webp` screenshots on the site (about 35–50 KB each); the `.png` files are originals.

## Rules from the portfolio plan (portfolio-plan.md)
- One short Timeline clip only, no new scene or long section. MOVA stays the only full case study.
- At most 3 screenshots in the optional reel, opening in a pop-up panel, not on the page.
- Replace the "Next reel" placeholder; the page must stay about the same length.
- Re-test at 1440 px and 390 px: no sideways scroll, no errors, still fast.

## About the project (for alt text and short descriptions)
Archivist is an enterprise AI knowledge assistant. Users upload PDFs and ask questions; every answer cites the document and page, the assistant says "not found" instead of guessing, and business actions (tasks, email drafts, support tickets) only happen after a person approves them, with a tamper-proof action log. Its design theme is "The Archive" (a library card catalogue: parchment, ink navy, brass, teal). All documents shown are fictional samples for "Northwind Services".

Suggested alt text:
1. "Archivist answering a leave-policy question with citations to the employee handbook, page 3"
2. "Archivist showing an AI-prepared task waiting for the user's approval"
3. "Archivist eval results: 30 of 30 test questions passed"
