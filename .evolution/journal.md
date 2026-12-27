# Evolution Journal (Section 18 — retention: last 500 cycles)

[2026-12-27T03:03:25-08:00] cycle=evo-20261227-01 prompt_version=3.1
DECISION: NO_OP
REASON: R2
RECON_SUMMARY: First-run dry cycle (Section 22) completed RECON+DECIDE with 0 tsc/audit errors, health_latency_ms={median:5.75,mad:1.89,n:5}, F1 (hardcoded vault seed fallback at server/workspaceStore.ts:57), F2 (Vite >1200 kB chunk warning on lib-DbM4P1Ls.js), B1 (NO_GIT_REPO), B2 (no npm test script).
EXTERNAL_EVIDENCE:
  - maps_to: F1 | query: "Node.js crypto createCipheriv aes-256-gcm secret key fallback management best practices" | domain: vertexaisearch.cloud.google.com | redactions_applied: 0 | outcome: relevant
  - maps_to: F2 | query: "Vite rollup chunkSizeWarningLimit large dynamic import wasm chunk splitting" | domain: vertexaisearch.cloud.google.com | redactions_applied: 0 | outcome: relevant
NEXT: Initialize git repo (B1) and add a minimal node --test suite (B2), then collect N=5 build_duration_ms samples before enabling Stage C/D mutations.

[2026-12-27T03:18:45-08:00] PREREQ_COMPLETE ref=evo-20261227-01 prompt_version=3.1
ITEMS: B1 (git init main + initial commit), B2 (npm test via node --import tsx --test, 7/7 pass), build_duration_ms N=5 samples ([5071,6072,6177,6380,7134] ms -> median=6177, mad=203, n=5; vite_internal median=4170, mad=200).
READY_FOR: Stage C/D isolated-branch cycles on next explicit trigger.

[2026-12-27T03:37:10-08:00] cycle=evo-20261227-02 prompt_version=3.1
DECISION: CANARY
WHAT: Replaced hardcoded fallback vault seed in server/workspaceStore.ts with a persisted per-install 32-byte CSPRNG key (data/.vault.key, mode 0600, gitignored) on isolated branch evolution/candidate-evo-20261227-02.
WHY:  server/workspaceStore.ts:57 (repro_hardcoded_seed_decrypts_ciphertext=true; tests/vault-key.test.ts)
BASELINE: static_security_findings = 1
PRIMARY_KPI_DELTA: -1 significant=yes
CROSS_KPI_DELTA: health_latency_ms (+0.60ms, sig=no), health_error_rate (0, sig=no), tsc_exit_code (0), unit_test_pass_count (+2), build_duration_ms (+348ms, sig=no), npm_audit_vulns (0) — none degraded
PROBE: repro=FAIL(3/3)->PASS(3/3) suite=9/9 reg=PASS
REVERT: git branch -D evolution/candidate-evo-20261227-02 (main untouched)
PARENT_HASH: dffe1be394e348072f7d5de4be7bc4cccfdf7cff
NEXT: Review/promote evolution/candidate-evo-20261227-02 (RISK=4 CANARY staged on branch, ephemeral staging port 3198 green) into main via git merge if ready; remaining open item is F2 (lazy WebLLM chunk warning).

[2026-12-27T04:02:15-08:00] HUMAN_RESOLUTION cycle=evo-20261227-02: merge
Human reviewed diff, verified probe results, merged via git merge --no-ff.
Merge commit: c1d40bc739c554dc21b1a431c5a648e39bacb08b. Branch deleted.
