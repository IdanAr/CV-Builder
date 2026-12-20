# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository layout

The actual application lives in **`cv-builder/`**, not the repo root. The root only holds `README.md` and `docs/superpowers/` (sprint specs/plans — present on disk but **git-ignored**, internal use only; the same applies to `cv-builder/docs/superpowers/`). There is deliberately **no lockfile or `package.json` at the repo root**: one used to sit there unused, and Next picked the repo root as its workspace root because of it, which changes output file tracing (see `outputFileTracingIncludes` in `next.config.mjs`). Don't reintroduce one. If you have a stale `node_modules/` at the root from before, it is inert and can be deleted. All commands below are run from `cv-builder/`.

## Commands

```bash
cd cv-builder
npm run dev         # dev server (Next.js App Router, localhost:3000)
npm run build        # production build
npm run lint          # ESLint (next/core-web-vitals + next/typescript)
npx tsc --noEmit      # type check (run this — no separate "typecheck" script exists)
npm run test          # Vitest, watch mode
npm run test:run      # Vitest, single run (what CI runs)
npx vitest run path/to/file.test.ts          # run a single test file
npx vitest run -t "test name substring"      # run tests matching a name
```

CI (`.github/workflows/*.yml`) runs, in order: `npm ci` → `npm run lint` → `npx tsc --noEmit` → `npm run test:run` → `npm run build` (with a placeholder `MONGODB_URI`, since the build evaluates `lib/db.ts` at module scope), all with `working-directory: cv-builder`. Match this locally before considering a change done.

Vitest defaults to `environment: 'node'` (`vitest.config.ts`); any test that renders React components must opt into jsdom with a `// @vitest-environment jsdom` comment at the top of the file. The `@/*` path alias resolves to the `cv-builder/` root in both TS and Vitest.

Env vars live in `cv-builder/.env.local` (copy from `.env.local.example`): `MONGODB_URI`, `AUTH_SECRET`, `AUTH_GITHUB_ID`/`AUTH_GITHUB_SECRET`, `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`, `ANTHROPIC_API_KEY`.

## Architecture

CVitae Studio is a Next.js 16 App Router app (React 19, Turbopack dev): AI-assisted résumé builder (JSON Resume schema) with PDF/DOCX export and a separate job-application tracking supertable. Auth via Auth.js v5 (GitHub/Google OAuth, MongoDB adapter, JWT sessions). AI features run on Claude Haiku 4.5 (`DEFAULT_MODEL`) via `@anthropic-ai/sdk`, except the cover letter fact check, which uses `COVER_LETTER_MODEL` (Claude Haiku 5.5), both in `lib/ai/models.ts` — there is no multi-provider router despite what an old PRD might suggest.

### Two-tree document model (core invariant)

Every résumé document has two decoupled trees plus tracking fields:

```
{
  title: string
  data: ResumeData   // JSON Resume v1.0.0 payload — all career facts; coverLetter is legacy only (letters now live in the `CoverLetter` collection, one per job; old `data.coverLetter` text is imported once into a legacy letter)
  meta: ResumeMeta    // design metadata — template, fonts, colors, margins, layout
  applicationStatus: 'draft' | 'applied' | 'interviewing' | 'offer' | 'rejected'
  targetCompany?: string
  targetRole?: string
}
```

The visual layer only ever *consumes* `data`. Switching templates or design settings touches `meta` exclusively. **Never let a visual/template concern reach into `ResumeData`** — this is the invariant every editor/template/export change must preserve.

Schemas are defined once in Zod (`lib/schemas/resume.zod.ts`, `lib/schemas/application.zod.ts`); TypeScript types are inferred from them, not hand-written separately. Extend the Zod schema first when adding fields.

### State flow

`useResumeEditorStore` (Zustand, `lib/stores/resume-editor.store.ts`) is the single source of truth in the editor: every keystroke updates `data`/`meta` immediately (marking `isDirty`), triggers a debounced paginated HTML/CSS live-preview re-render, and a separate debounced autosave `PATCH /api/resumes/:id`. The actual PDF/DOCX binary is **never** compiled on keystroke — `@react-pdf/renderer` only runs on the export routes and the server-side preview-pagination endpoint (`/api/preview/pagination`, rate-limited separately from AI calls).

### AI pipeline: Generate → Critique → Refine

Every AI-authored piece of content (bullet points, summaries, ATS rewrites, cover letters) goes through the same three-step chain in `lib/ai/pipeline.ts` (plus `ats-fix-pipeline.ts`, `lib/ai/cover-letter/`): generate a draft → critique it against the source input (numbers traceable? action verbs? tone?) → refine into final text. Cover letters are written by a background job (`lib/ai/cover-letter/job.ts`, QStash worker at `/api/cover-letters/worker`, `after()` fallback), which writes with the original single prompt (`classic.ts`; the owner chose its wording in two blind reads, so do not edit the prompt), then fact-checks the letter and corrects single sentences, then runs the hallucination guard. The plan-write-critique writers (`pipeline.ts`, `write-with-critique.ts`) lost those reads and only serve the eval harness, apart from helpers `classic.ts` imports. Independently, `hallucination-guard.ts`'s `detectHallucinations()` compares the final output's numeric claims and skill terms against the user's original text; anything unmatched is returned as `pendingApprovals` and must be surfaced in the UI for explicit user approval before being written to the schema. **Any new AI-generated content must pass through this guard.** The job-search pipeline is the one writer that stores text first and asks after: its flagged phrases are saved as the CV's top-level `pendingApprovals`, and the editor's review bar (`components/editor/use-claim-review.ts`) clears each one when the user confirms it or edits it out. Bar and highlights find a phrase by position, through `data-pv-claimable` on the summary and every work bullet, so a new template must mark both. All AI and upload endpoints are rate-limited (`lib/rate-limit.ts`): counters live in MongoDB (`models/RateLimitCounter.ts`, fixed window, TTL-expired) so the limit holds across serverless instances, with the in-memory bucket as the Vitest store and the database-failure fallback. AI routes go through `checkAiRateLimit` (10/min plus `AI_DAILY_LIMIT` per UTC day, default 100) and answer with `aiRateLimitedResponse`; new AI routes must use the same gate.

### Templates & export modes

Five visual templates (Classic, Modern, Minimal, Executive, Sidebar; `components/templates/` for live preview, `lib/pdf/templates/` for PDF) plus a dedicated `AtsPdfTemplate` used only for ATS-safe export. Every export call picks a mode:
- `designed` (default) — the résumé's assigned visual template.
- `ats` — ignores the visual template entirely, renders `AtsPdfTemplate`: strictly linear reading order, no columns/decoration, for parser compatibility.

DOCX export (`lib/docx/resume-docx.ts`) always uses native paragraph styles regardless of mode (no text boxes/floating objects/nested tables; web fonts mapped to ATS-safe system fonts). **Any multi-column PDF/DOCX layout change must preserve linear reading order in `ats` mode** — verify by actually exporting in that mode, not just visually inspecting `designed`.

`meta.fontScale` (0.9-1.1, default 1) multiplies every text size in the preview, PDF and DOCX: preview via each template's `sz()` helper, PDF via `withFontScale` (stylesheets) and `scalePt` (inline sizes) in `lib/pdf/font-scale.ts`, applied explicitly with no React context, DOCX via `applyFontScaleToDocx` (`lib/docx/scale-docx.ts`). New hard-coded sizes must go through the same helpers.

### Application tracking (separate subsystem)

Lives in its own collection/UI (`/dashboard/applications`, `components/applications/`, `lib/applications/`), decoupled from résumés so board columns/sort/filters are user-level config rather than per-résumé state:

```
Application        { userId, company, role, status, resumeId, customFields{...} }
ApplicationActivity { applicationId, field, oldValue, newValue, changedAt }  // diff-and-log audit trail
BoardConfig         { userId, columns: BoardColumn[], sort: SortEntry[] }    // one per user
```

`BoardColumn` mixes built-in fields (`company`, `role`, `status`, `resumeId`, `createdAt` — reorderable, not deletable) with unlimited custom columns (`text | number | date | url | select | status | checkbox`). Every `PATCH` to an application row is diffed and appended to `ApplicationActivity` — when adding a new editable field, wire it into the diff-and-log path, not just the update handler.

### Job search pipeline

Scraped jobs flow through one funnel (Found, Matched, Drafted, Ready, Applied, plus Archive) rendered by the pipeline inbox at `/dashboard/jobsearch`. A job's stage is derived only by `stageOf` / `stageQuery` (`lib/jobsearch/stages.ts`), never stored or re-implemented per component. The inbox reads `GET /api/jobsearch/scraped-jobs?stage=` (cursor-paginated), and every mutation announces itself through `notifyScrapedJobsChanged` so the list and the sidebar count re-read. Profiles, rules and settings live under `/dashboard/jobsearch/sources`; the old per-profile and notifications routes redirect.

### Auth & route protection

`proxy.ts` (Next.js 16's rename of the old `middleware.ts`) uses Auth.js's `authorized` callback (`auth.config.ts`) gated on `matcher: ['/dashboard/:path*', '/api/resumes/:path*', '/api/applications/:path*', '/api/preview/:path*', '/api/jobsearch/:path*', '/api/account/:path*']`. All API routes under those prefixes are expected to be session-scoped via the `auth()` wrapper and filtered to the requesting user — new routes under these paths must follow the same pattern, and `proxy.test.ts` should be extended when matcher coverage changes.

### Directory map

```
cv-builder/
├── app/
│   ├── (auth)/signin/                       # GitHub / Google sign-in
│   ├── (dashboard)/                          # layout.tsx (AppShell), error.tsx and not-found.tsx boundaries for every dashboard route
│   │   └── dashboard/                         # Overview, cvs/ (library), applications/, jobsearch/ (pipeline inbox, sources/), settings/, resumes/[id]/ (editor)
│   └── api/                                  # resumes/, applications/, jobsearch/, preview/pagination/, auth/
├── components/
│   ├── editor/       # EditorShell, EditorTopBar, PreviewToolbar, EditTab, DesignPanel, PreviewTab, ClaimReviewBar and ClaimHighlights (AI claims review), forms/, design/ (TemplateGrid, FontSection, SpacingControls, ColorField, ColumnsSection, SegmentedControl)
│   ├── templates/     # HTML/CSS live-preview templates (5)
│   ├── ats/            # AtsScorePanel, AtsFixReviewPanel
│   ├── ai/              # AiSuggestButton
│   ├── coverletter/      # CoverLetterPanel, LetterList, LetterNotes, LetterProgress, DesignPicker, use-cover-letters, use-letter-deletion
│   ├── applications/      # ApplicationsView, Board, Table, Filters, ActivityLog, ColumnForm
│   ├── jobsearch/           # ProfileList, ProfileFormDialog (+ profile-form/ steps), ProfileSettings, RuleBuilder (Sources and rules)
│   ├── pipeline/            # PipelineInbox, StageTabs, PipelineList, JobDetail, hooks (usePipelineJobs, usePipelineActions)
│   ├── shell/       # AppShell, SidebarNav, SidebarUserMenu: the authenticated app shell (collapsible sidebar, drawer below 768px)
│   ├── overview/     # Overview page: NeedsYou, PipelineStrip, RecentCvs, FirstRun
│   ├── cvs/           # CV library: CvLibrary, CvTable, CvCards, CvThumbnail, FavoriteButton
│   ├── account/        # ExportDataSection, DeleteAccountSection (settings page)
│   └── ui/              # Button, Card, Badge, Popover, Menu, Dialog, Toaster, Skeleton, ...; AppNavbar and Plasma serve marketing/legal pages only
├── lib/
│   ├── ai/             # pipeline.ts, ats-fix-pipeline.ts, cover-letter/ (classic.ts: writer and fact check; background job; eval-only writers), jd-extraction-pipeline.ts, keyword-analysis-pipeline.ts, hallucination-guard.ts, models.ts
│   ├── coverletter/      # design.ts (Classic / Accent edge, defaulting from the CV template), header.ts, body.ts (text and list blocks), accent.ts, render-input.ts, export-input.ts: what the letter PDF/DOCX export is handed
│   ├── ats/             # scorer.ts, keywords.ts
│   ├── claims/           # locate.ts (where a flagged phrase sits in the data), dom.ts (and in the preview), focus-field.ts
│   ├── api/              # data-access layer used by app/api/** routes: resumes.ts, applications.ts, board-config.ts, jobsearch-profiles.ts, jobsearch-rules.ts, scraped-jobs.ts, cover-letters.ts
│   ├── applications/       # cells.ts, filter.ts, order.ts, sort.ts, types.ts
│   ├── jobsearch/            # apply.ts, scan.ts, rules.ts, queue.ts, sources/ (Comeet adapter+resolver)
│   │                         # stages.ts, pipeline-url.ts, job-actions.ts  # the funnel: stageOf/stageQuery, inbox URL state, action table
│   ├── docx/                   # resume-docx.ts
│   ├── pdf/templates/           # 6 @react-pdf/renderer templates incl. AtsPdfTemplate
│   ├── schemas/                   # resume.zod.ts, application.zod.ts, jobsearch.zod.ts — single source of truth
│   ├── stores/                      # resume-editor.store.ts, toast.store.ts (Zustand)
│   ├── upload/                        # parse-file.ts, extract-resume.ts
│   ├── job-url/                       # safe-fetch.ts (SSRF-guarded fetch of a user-supplied job link), extract.ts (JSON-LD JobPosting, else page text)
│   ├── editor/design-presets.ts, editor/use-format-score.ts, editor/tabs.ts, fonts/pairings.ts   # spacing/margin presets, font pairings for the Design panel
│   ├── design/            # color-tokens.ts (semantic colours), tokens.ts, font-scale.ts; __tests__/legacy-utilities.test.ts is the ratchet
│   └── rate-limit.ts, export-mode.ts, preview-pagination.ts, mongodb.ts, auth.ts, db.ts
├── models/                # Mongoose models: Resume.ts, Application.ts, ApplicationActivity.ts, BoardConfig.ts, JobSearchProfile.ts, JobSearchRule.ts, ScrapedJob.ts, CoverLetter.ts
└── docs/superpowers/       # sprint-by-sprint specs/ and plans/ — git-ignored, local only
```

## Design system

Colours come from semantic tokens in `lib/design/color-tokens.ts` (surface, text, border, accent, danger, ...), wired into `tailwind.config.ts`; use those names instead of raw palette classes. The radius scale is `rounded-control`, `rounded-chip`, `rounded-card`, `rounded-overlay` (plus `rounded-full`), and type is Geist. A global `prefers-reduced-motion` rule in `app/globals.css` shortens all animation and transitions, and `Button` floors every size at 40px below `sm` for touch targets.

`cv-builder/lib/design/__tests__/legacy-utilities.test.ts` is a ratchet over the whole app: it scans every `.tsx`/`.ts` file under `components/` and `app/` (excluding `components/ui/Plasma*`, test files, `__tests__` and `app/api/`) plus the `.tsx` files under `lib/` (excluding `lib/design/**`). Its rules are `bg-white`, `text-white`, off-scale radii (`rounded-md|lg|xl|2xl`), extra off-scale radii (`rounded-sm`, `rounded-3xl` and side or corner radii such as `rounded-t-lg`, `rounded-tl-md` or a bare `rounded-t`, and arbitrary `rounded-[...]`), bare `rounded`, off-scale shadows (`shadow-sm|md|lg|xl|2xl`), bare `shadow` and `shadow-inner` (`shadow-popover` is the only allowed shadow), arbitrary text sizes such as `text-[11px]` or `text-[length:.8rem]`, any `accent-*` utility, heavy font weights (`font-semibold|bold|extrabold|black`), gradients, raw palette colours (including the numbered `danger`, `success` and `warning` steps and `black/white` with alpha), inline `rgb(var(--color-accent-*))`, `focus:` ring/border, and three inline-style rules: heavy `fontWeight` (600 and up, or `'bold'`/`'bolder'`/`'semibold'`), a literal `boxShadow` string (flagged unless it is exactly `none` or starts with `var(`), and an inline `fontSize` under 12 (such as `fontSize: '10px'` or `fontSize: 11`). The inline `fontWeight` and `fontSize` rules are skipped under `components/templates/`, `lib/pdf/` and `app/opengraph-image.tsx`, because react-pdf and satori need literal weights and sizes and the live preview must match the PDF; every other rule applies there. A static scan cannot see class names assembled by string concatenation or template pieces such as `bg-${tone}-500`, or looked up from a variable, so those need review by eye. The smallest text size is 12px (`text-xs`). `cn()` (`lib/utils.ts`) is configured with the custom radius and shadow classes (`rounded-control|card|overlay|chip`, `shadow-popover`), so overrides like `cn('rounded-chip', 'rounded-full')` merge correctly. A count may only go down, new files must be clean, and the test also fails on a baseline that is higher than reality. `BASELINE` holds only `components/editor/design/SegmentedControl.tsx` (its single active-segment `shadow-sm`), `components/ui/Button.tsx` (the `danger` variant, which has no semantic action-fill token) and `components/editor/PreviewEditOverlay.tsx` (an inline-styled floating menu whose popover shadow has no CSS variable); every non-zero entry must carry a `// kept:` reason comment, which a third test enforces. Marketing, sign-in, legal pages and `AppNavbar` are in scope (they use the semantic tokens); only the `Plasma` WebGL art is excluded. Product copy uses only font weights 400 and 500 and no em-dashes.

## Contributing conventions (from README)

This repo follows a sprint-based workflow: each feature sprint has a design spec (`docs/superpowers/specs/`) and implementation plan (`docs/superpowers/plans/`) before merge. These live on disk but are git-ignored, so they are visible while working locally and never pushed. When adding a feature:

1. Extend the relevant Zod schema first (`lib/schemas/`) — it drives both runtime validation and inferred TS types.
2. Keep the `data` tree and `meta`/design tree decoupled — never let template concerns leak into `ResumeData`.
3. New AI-generated content must pass through the hallucination guard.
4. Multi-column PDF/DOCX layouts must preserve linear reading order for ATS parsers — verify with the `ats` export mode.
5. Add/update tests alongside the change; `npm run test:run` should stay green.
