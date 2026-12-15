# Continuity · Enterprise AI Knowledge Assistant

Ask your company documents anything. Answers cite the document and page, the assistant refuses when the answer isn't in your files, and business actions (tasks, email drafts, tickets) wait for human approval with a full action log.

> Status: **Phase 1 of 6 (foundation)**: sign-in, secure PDF upload with page-by-page text, per-user isolation.

## Stack
React + Vite on Vercel · Supabase (Auth, Postgres, Storage, row-level security) · pdf.js (page-aware PDF reading in the browser)

## Security
- Row-level security on every table and on the file bucket: each user sees only their own documents.
- Only the publishable Supabase key is used in the browser; no secret keys in code.
- Upload limits: PDF only, 10 MB, 100 pages, 15 documents per user.

## Sample data
`samples/` holds handbooks for **Lumora Pictures, a fictional company** invented for this demo (`python3 samples/make_samples.py` rebuilds them). No real or private documents are used.

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env` and fill in the Supabase URL and publishable key.
3. `npm run dev`
