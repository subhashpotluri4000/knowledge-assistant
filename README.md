# Continuity · Enterprise AI Knowledge Assistant

Ask your company documents anything. Answers cite the document and page, the assistant refuses when the answer isn't in your files, and business actions (tasks, email drafts, tickets) wait for human approval with a full action log.

> Status: **Phase 1 of 6 (foundation)**: sign-in, secure PDF upload with page-by-page text, per-user isolation.

## Stack
React + Vite on Vercel · Supabase (Auth, Postgres, Storage, row-level security) · pdf.js (page-aware PDF reading in the browser)

## Security
- Row-level security on every table and on the file bucket: each user sees only their own documents.
- Only the publishable Supabase key is used in the browser; no secret keys in code.
- Upload limits: PDF only, 10 MB, 100 pages, 15 documents per user.

## Testing
Testing follows the guides from [ECC](https://github.com/affaan-m/ECC) (copied into `.claude/`, see `.claude/README.md`).

| Layer | Tool | What it proves | Run |
|---|---|---|---|
| Components | Vitest + React Testing Library + MSW + axe | Sign-in, upload, delete and error flows; accessibility | `npm test` |
| PDF reading | Vitest (Node) on the real sample PDFs | Each fact is read from the right page (citations depend on it) | `npm test` |
| Real browser | Playwright, phone (Pixel 7) and laptop (1440 px) | Real pdf.js upload in Chrome, no sideways scroll, colour contrast, tabs and reload | `npm run test:e2e` |
| Database security | SQL test with two fake users, fully rolled back | Users can never see, change or add to each other's documents or files | `tests/db/rls_phase1.sql` |

Current results: **25/25 component tests, 8/8 real-browser tests, 11/11 database security checks.** GitHub Actions runs the first two on every push.

Bugs the tests caught (each now has a regression test):
1. pdf.js v6 removed `document.destroy()`: every real upload would have failed after reading. Fixed by destroying the loading task.
2. A failed sign-out request left the person signed in with no message. Sign-out now clears this device first.
3. Accessibility: low-contrast grey text, a mislabelled logo button, wrong heading order, and no `main` landmark on sign-in.

First time on a new PC: `npx playwright install chromium`.

## Sample data
`samples/` holds handbooks for **Lumora Pictures, a fictional company** invented for this demo (`python3 samples/make_samples.py` rebuilds them). No real or private documents are used.

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env` and fill in the Supabase URL and publishable key.
3. `npm run dev` (or double-click `START-KNOWLEDGE-ASSISTANT.bat` on Windows)
