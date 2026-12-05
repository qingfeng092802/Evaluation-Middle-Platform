<!-- README_SYNC: source=main@v1.1.0; updated=2026-12-05 -->

<p align="center">
  <a href="./README.md">简体中文</a> · English
</p>

<div align="center">

# Evaluation Middle Platform

### An engineering-grade LLM & Agent regression evaluation workbench and CI quality gate

[![GitHub Stars](https://img.shields.io/github/stars/qingfeng092802/Evaluation-Middle-Platform?style=for-the-badge&logo=github&label=Stars&color=0ea5e9)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers)
[![Release v1.1.0](https://img.shields.io/badge/release-v1.1.0-2563eb?style=for-the-badge&logo=git&logoColor=white)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/releases/tag/v1.1.0)
[![Runtime](https://img.shields.io/badge/Node_%3E%3D24_|_Next.js_16_|_Tailwind_4_|_Zod_4_|_PG_18-1f2937?style=for-the-badge)](./package.json)
[![Stack](https://img.shields.io/badge/React_19_|_Drizzle_0.45_|_Vitest_5_|_Table_9_|_ECharts_6-0f172a?style=for-the-badge)](./package.json)
[![Tests 982 passed](https://img.shields.io/badge/tests-982%20passed%20(89%20files)-16a34a?style=for-the-badge)](./tests)
[![Security 0 Critical/High](https://img.shields.io/badge/audit-0_Critical_%2F_0_High-059669?style=for-the-badge)](./docs/SECURITY.md)
[![Last Commit](https://img.shields.io/github/last-commit/qingfeng092802/Evaluation-Middle-Platform/main?style=for-the-badge&color=334155)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/commits/main)
[![GitHub Issues](https://img.shields.io/github/issues/qingfeng092802/Evaluation-Middle-Platform?style=for-the-badge&color=475569)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/issues)

**If this evaluation workbench helps your team catch LLM regressions before shipping, please give it a <a href="https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers">Star</a> so other AI engineers can discover it.**

<img src="./docs/screenshots/demo-console-tour.gif" alt="Evaluation Middle Platform Dark Console live tour: theme switch, AI synthesis, Kappa calibration, SVG trace timeline, APO prompt optimizer, and /api-docs" width="100%" />

</div>

---

## Why Evaluation Middle Platform

After tweaking a prompt, swapping a model, or tuning RAG retrieval, engineering teams run into the same recurring blind spots: **answers seem worse, yet nobody can prove whether the model regressed or the test set silently shifted; costs cannot be audited across retries, and regressions slip past PR reviews without an automated gate.**

This repository unifies the entire loop into a self-hosted, single-repo engineering console: **detect regression -> inspect execution trace -> calibrate with human labels -> optimize prompts -> enforce CI quality gates**.

| Dimension | Ad-hoc Scripts & Manual Spot-Checks | Evaluation Middle Platform (`v1.1.0`) |
|---|---|---|
| **Datasets & Versioning** | Mutable CSV/JSON files; historical comparisons drift silently | **Immutable snapshots + PostgreSQL triggers**: canonical `content_hash` deduplication; 9 core tables block `UPDATE`/`DELETE` at DB level |
| **Agent Path Visibility** | Black-box text output only; wrong tool calls still score high | **Agent Trace + `tool_sequence_match`**: persists execution traces and renders an SVG timeline of Thought / Tool Call / Final steps |
| **Cost Accountability** | Unverified gateway numbers; historical runs break when prices change | **`model_prices` single source of truth**: price snapshots frozen per run; separate `cost_target` and `cost_judge` 4D ledger |
| **Judge Calibration** | Uncalibrated LLM-as-a-Judge scores with zero human agreement check | **Append-only blind review + Cohen's Kappa**: real-time calibration with strict `INSUFFICIENT_DATA` and `ZERO_VARIANCE` guards |
| **Prompt Improvement** | Diffing logs by hand and guessing why a case broke | **Side-by-side Diff + one-click APO**: pinpoints `REGRESSED` cases and generates structured diagnosis with rewritten prompts |
| **CI/CD Enforcement** | Screenshots pasted into chat; no automated merge block | **L1/L2/L3 quality gates**: CI callback token pull mode, GitHub Webhook push mode, and cooperative run cancellation |

---

## 5-Step Quickstart

With **Docker Desktop / Engine** and **Node.js >= 24** installed, run the `quickstart` script to verify Docker, generate `.env`, boot PostgreSQL 18, apply all 29 SQL migrations, seed demo fixtures, and start the full stack locally.

```bash
# 1. Clone repository & enter source root
git clone https://github.com/qingfeng092802/Evaluation-Middle-Platform.git
cd Evaluation-Middle-Platform/src
```

```powershell
# 2A. Windows (PowerShell): 1-command startup
.\quickstart.ps1
```

```bash
# 2B. macOS / Linux: 1-command startup
chmod +x quickstart.sh && ./quickstart.sh
```

```text
Local consoles & endpoints (100% offline-capable, zero external CDN or font requests):
- Evaluation Workbench: http://127.0.0.1:3000
- Interactive OpenAPI Docs: http://127.0.0.1:3000/api-docs
- Prometheus Metrics: http://127.0.0.1:3000/api/metrics
- Local Fixture Gateway: http://127.0.0.1:18787/health
```

> Write operations (creating datasets/targets, launching runs, blind human labeling) require an API key (`PLATFORM_API_KEY` for `ROLE-A`, or `PLATFORM_ADMIN_KEY` for `ROLE-B` baseline approvals) via the header unlock bar. See [`docs/USER-GUIDE.md`](./docs/USER-GUIDE.md) for the full walkthrough.

<details>
<summary>Expand: Real Model E2E Verification & Full Quality Gates</summary>

```bash
# Optional: Run real OpenAI-compatible target E2E verification (requires SCNET_* / provider key in .env)
npx tsx scripts/e2e-real-t1.ts

# Quality gates & test suite (isolated eval_platform_test DB)
npm run typecheck
npm run lint:design
npm test
npm run build
```

```bash
# Scrape runtime observability metrics in Prometheus text or JSON format
curl -s http://127.0.0.1:3000/api/metrics
curl -s -H "Accept: application/json" http://127.0.0.1:3000/api/metrics
```

</details>

---

## Feature Tour (Real Console Screenshots)

### 1. AI Dataset Synthesis & Immutable Validation (PG-05 `/datasets`)
Supports line-numbered validation for JSONL and RFC4180 CSV imports alongside **AI Dataset Synthesis**, calling configured LLM providers to output schema-compliant JSONL test cases with exact input/output token accounting.

![AI Dataset Synthesis modal](./docs/screenshots/pg05-ai-synthesize.png)

### 2. Append-Only Blind Labeling & Live Cohen's Kappa Calibration (PG-03 `/runs/[runId]`)
Reviewers submit immutable `good` / `bad` verdicts without mutating historical records. The calibration card recalculates binary Cohen's Kappa (`score >= 0.6`) on the fly and safeguards `INSUFFICIENT_DATA` and `ZERO_VARIANCE` edge cases.

![Blind labeling and live Cohen's Kappa card](./docs/screenshots/pg03-pg04-kappa-label.png)

### 3. Agent Trace Timeline & `tool_sequence_match` Evaluator (PG-04)
Built-in `tool_sequence_match` verifies ordered tool execution against expected sequences (returning `score: null` when trace is absent so overall scores are never diluted). Inspect every Thought, Tool Call, latency, and Final output in a pure SVG timeline drawer.

![PG-04 pure SVG Agent Trace Timeline](./docs/screenshots/pg04-trace-badcase.png)

### 4. A/B Regression Comparison & One-Click APO Optimizer (PG-08 `/runs/compare`)
Compare two runs over the same immutable dataset version with Split/Unified text diffs and operator radar charts. On any `REGRESSED` case, trigger Automatic Prompt Optimization (APO) to inspect side-by-side prompt changes, root-cause diagnosis, and token cost (with manual prompt fallback for T2 HTTP targets).

![APO side-by-side prompt optimization dialog](./docs/screenshots/pg08-apo-optimize-dialog.png)

### 5. Dark Console Interactive OpenAPI 3.1 Portal (`/api-docs`)
Parses [`contracts/openapi.yaml`](./contracts/openapi.yaml) (43 paths, 69 schemas) directly on the server with zero external asset calls and themed Swagger UI controls matching the Dark Console design tokens.

![/api-docs Dark Console OpenAPI portal](./docs/screenshots/api-docs-dark-console.png)

---

## Architecture & Verified Baseline

```text
D:\Evaluation Middle Platform\src  (Git Root · package: eval-platform)
├── app/            # Next.js 16 App Router + proxy.ts auth gate (11 pages, 46 API route.ts, ErrorBoundary)
├── components/     # Radix UI + Tailwind CSS v4 (CSS-first) Dark Console, TanStack Table 9, ECharts 6, SVG TraceTimeline
├── contracts/      # @eval-platform/contracts workspace (Zod 4 single source of truth + openapi.yaml)
├── db/             # PostgreSQL 18 · 29 SQL migrations (0001..0029), 22 tables, 22 immutability triggers, Drizzle 0.45
├── lib/            # AES-256-GCM key cipher, 7 deterministic operators + Judge, Kappa, @prometheus-io/client metrics
├── worker/         # Persistent background worker (claim_next_run SKIP LOCKED, p-limit, cooperative cancel)
├── scripts/        # dev-all.ts, e2e-real-t1.ts, check-tokens.mjs, pw-local.ts
└── docs/           # User guide, security audit, multi-tenant architecture study, design tokens & specs
```

### Verified Engineering Baseline (`v1.1.0` · `Next 16.5.0 + Tailwind 4.3.5 + Zod 4.6.7 + PG 18`)
- **Automated Tests & Browser Walkthrough**: **89 test files / `982 passed` / `0 failed` / `0 skipped`** via Vitest 5 against an isolated PostgreSQL 18 `eval_platform_test` DB and real Edge checks (`PW_CORE_PATH`), plus a 5-page light/dark (10-screenshot) walkthrough with zero `console.error` or `pageerror`.
- **Concurrency & Resilience Benchmark** (200-case suite): `concurrency=32` completed 200 cases in **`4.22s`** (`47.40 cases/s`, 200/200 1:1 SSE stream parity); mid-run `POST /api/runs/{id}/cancel` transitioned to `CANCELLED` within **`251 ms`** with smooth live progress frames.
- **Production Observability & Security**: `GET /api/metrics` (`@prometheus-io/client@0.16.1`) exports 6 cold-start zero-initialized Gauges, `http_request_duration_seconds` P95 histogram, and `db_pool_*` saturation metrics (optional `METRICS_BEARER_TOKEN`); `npm audit` reports **`0 Critical / 0 High`** (4 Moderate dev-only `drizzle-kit` notices).

### Scope & Known Boundaries
- **Single-Workspace Runtime**: Currently runs with `workspace_id='default'` on `datasets` and `targets`. The PostgreSQL Row Level Security (RLS), JWT `tenant_id`, and `withTenantTx` evolution blueprint is documented in [`docs/ARCHITECTURE-TENANT.md`](./docs/ARCHITECTURE-TENANT.md) without altering runtime tables yet.
- **Physical Training Isolation**: Evaluation scores, human labels, and badcases must never be routed back into model training or fine-tuning pipelines.
- **Dependency Pinning Policy**: Major upgrades to Next 16, React 19, Tailwind 4, Zod 4, Drizzle 0.45, Vitest 5, TanStack Table 9, ECharts 6, and PostgreSQL 18 shipped in `v1.1.0`; only peer-locked `js-yaml@4.3.2`, `eslint@9.39.4`, and `typescript@5.9.3` remain pinned as documented in [`docs/SECURITY.md`](./docs/SECURITY.md).
- **License Status**: No `LICENSE` file is currently included in this repository (source-visible for local self-hosting and internal engineering evaluation; add an explicit license file before open-source or commercial distribution).

---

## Documentation Index

- User Walkthrough (Unlock keys, datasets, AI synthesis, concurrent runs, Kappa, APO): [`docs/USER-GUIDE.md`](./docs/USER-GUIDE.md)
- OpenAPI 3.1 Contract Skeleton: [`contracts/openapi.yaml`](./contracts/openapi.yaml)
- Dependency Security Audit Report: [`docs/SECURITY.md`](./docs/SECURITY.md)
- Multi-Tenant RLS Architecture Proposal: [`docs/ARCHITECTURE-TENANT.md`](./docs/ARCHITECTURE-TENANT.md)
- LiteLLM Sidecar & Live Model Setup: [`docs/LITELLM-SETUP.md`](./docs/LITELLM-SETUP.md)
- Engineering Rules, Visual Tokens & Handoff Baseline: [`docs/工程规则.md`](./docs/工程规则.md) · [`docs/facts/DESIGN.md`](./docs/facts/DESIGN.md) · [`docs/HANDOFF.md`](./docs/HANDOFF.md) · [`AGENTS.md`](./AGENTS.md)

---

If this workbench helps you catch model regressions early and build repeatable CI gates, consider giving it a [**Star**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers), watching [**Releases**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/releases), or sharing real-world evaluation scenarios in [**Issues**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/issues).
