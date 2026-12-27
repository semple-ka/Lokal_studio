# Evolution Backlog (Section 18 — bounded retention: 90d resolved/abandoned, 180d PROBED_FAILED)

## Active Items

### F1 [MEDIUM] — Hardcoded Fallback Vault Seed (`FAIL-6`)
- **status:** OPEN
- **source:** `server/workspaceStore.ts:57`
- **detected:** 2026-12-27 (`evo-20261227-01`)
- **summary:** `deriveKey()` falls back to `'lokal-studio-default-local-vault-seed'` when both `CONNECTOR_ENCRYPTION_SECRET` and `GEMINI_API_KEY` are unset.
- **risk_note:** `RISK=4` (persistence/encryption compatibility with `data/workspace.json` across restarts; requires versioned key envelope or configured env secret + CANARY).

### F2 [LOW] — Oversized Lazy-Loaded Vite Chunk Warning (`FAIL-2`)
- **status:** OPEN
- **source:** `vite build` output (`dist/assets/lib-DbM4P1Ls.js`, 6,139.64 kB raw / 2,194.24 kB gzip)
- **detected:** 2026-12-27 (`evo-20261227-01`)
- **summary:** Build emits `Some chunks are larger than 1200 kB after minification` from lazy-imported `@mlc-ai/web-llm` (and `wllama-DBdA1zH0.wasm` asset at 10,838.65 kB raw).

## Resolved Items

### B1 [HIGH] — Missing Git Repository (`NO_GIT_REPO`)
- **status:** RESOLVED
- **resolved:** 2026-12-27 (post-`evo-20261227-01` prerequisite setup)
- **summary:** Initialized git repository on branch `main` with `.gitignore` excluding `node_modules/`, `dist/`, `data/*.json`, `.env*`, and `android/app/src/main/assets/public/`.

### B2 [MEDIUM] — Missing Automated Unit/Regression Test Runner (`npm test`)
- **status:** RESOLVED
- **resolved:** 2026-12-27 (post-`evo-20261227-01` prerequisite setup)
- **summary:** Added `npm test` (`node --import tsx --test tests/*.test.ts`) and `tests/core-helpers.test.ts` (7/7 tests passing across `normalizeSandboxPath`, `clampFiniteNumber`, and `isTerminalCommandBlocked`).
