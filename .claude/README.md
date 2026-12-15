# ECC testing guides (vendored)

These files come from **ECC** (https://github.com/affaan-m/ECC, MIT licence, see ECC-LICENSE), commit `c4c6251`.
ECC is a library of skills and agents for AI coding assistants. It is not a runtime package,
so only the guides this project actually follows are copied here; the app does not depend on ECC.

| Guide | Used for |
|---|---|
| skills/react-testing | Vitest + React Testing Library + MSW network fakes + axe accessibility checks (`tests/unit`) |
| skills/e2e-testing | Playwright real-browser tests on phone and laptop sizes (`tests/e2e`) |
| skills/ai-regression-testing | Every bug found gets a named regression test before it is fixed |
| skills/eval-harness | Phase 5: the 30-question answer-quality eval |
| agents/rag-pipeline-reviewer | Phases 2-5: review checklist for retrieval, citations and the "not in the documents" fallback |
