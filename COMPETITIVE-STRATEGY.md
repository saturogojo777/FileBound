# FileBound — Competitive Strategy

> **Status:** DRAFT for owner review, 26 December 2026. Companion to `PLAN.md`.
> Prices/limits below are snapshots from vendor pricing pages and dated
> comparisons read during research; they vary by region and change often.
> Treat every number as "as published, late 2026" — verify before quoting
> publicly. No figure here is invented; where vendors hide the number, we
> say so (that opacity is itself a strategy point, §4).

---

## 1. The market we're entering, honestly

Online PDF tools are a mature, SEO-dominated commodity market. The five
named competitors stack up very differently:

| Competitor | Model | Processing | Free tier in one line |
|------------|-------|-----------|------------------------|
| **iLovePDF** | Freemium SaaS | Their servers (EEA default); files deleted ≤2h | "Limited processing" — caps unpublished |
| **Smallpdf** | Freemium SaaS | Their servers; deleted ~1h | Daily download/conversion limits |
| **Sejda** | Freemium SaaS (+ paid desktop) | Their servers (~2h); desktop app is local | 3 tasks/hour, page/MB caps, 10 OCR pages |
| **PDF24** | Free, ad-funded (+ free Windows desktop) | Their servers (online, ≤1h); Creator app local | Genuinely unlimited online — ads are the price |
| **Stirling-PDF** | Open-core, self-hosted | *Your* server / desktop app | All hand-run tools free (5 users self-hosted); automation metered |
| **FileBound (us)** | Free, open-source, static website | **Your browser. No server exists.** | **Everything, unlimited, no account — because marginal cost is $0** |

Two uncomfortable truths shape the whole strategy:

1. **PDF24 already gives away unlimited free tools.** We cannot win on
   "we're free" against free. We win on *how* it's free: no upload, no
   ads, no Windows-only desktop app, no server holding your payslip for
   an hour.
2. **Stirling-PDF already gives away everything to self-hosters.** We
   cannot win on features against 50+ server tools. We win on *zero
   setup*: Stirling needs Docker/a server (or a desktop install) and
   technical confidence; FileBound needs a browser tab. Different users.

Our wedge, in one sentence: **the only major toolkit in this set where
your file physically cannot leave your device, with no account, no ads,
no daily counter — and you can verify that claim yourself.**

---

## 2. Competitor-by-competitor: what they charge for and restrict

### 2.1 iLovePDF

- **Paid:** Premium from **$5/month billed yearly ($60/yr)** or ~$9/month
  monthly (incl. VAT); Business tier above that. Premium removes
  processing limits, adds desktop/mobile apps, higher file-size-per-task,
  batch processing, no ads.
- **Free (Basic):** core tools available, but **"limited document
  processing"** with both batch size and file-size-per-task marked
  "Limited" — *exact numbers unpublished* (per-tool caps vary; e.g.
  conversions ~1 file / 15 MB in third-party teardowns). Ads on free.
  No account needed for basic web tools; account needed for saved/history
  and Premium features.
- **Privacy mechanics:** files upload to iLovePDF servers (EEA by
  default), auto-deleted within ~2 hours ("Delete now" available);
  signed documents retained far longer under their terms. Desktop app
  processes locally but is a Premium feature.
- **Where it hurts users:** hitting an invisible cap mid-task with a
  confidential file already uploaded; renewal/trial friction.

### 2.2 Smallpdf

- **Paid:** Pro roughly **$12–15/month or ~$108–120/year** depending on
  region/billing (Swiss pricing page showed CHF 10/mo billed yearly —
  regional variance is large). Team plans per-seat (2–19 users, custom
  business above). Pro removes limits and unlocks stronger compression,
  full OCR, text editing, e-sign (Sign.com: free only 2 docs/month).
- **Free:** toolset visible, but **daily download/conversion limits**
  (third-party tests observed ~2 conversions/day) and restricted mobile
  app access. No account needed for basic tries.
- **Privacy mechanics:** upload over TLS to Smallpdf servers, deleted
  after ~1 hour for most tools.
- **Where it hurts users:** the daily wall arrives exactly when someone
  has a deadline batch; best compression quality is paywalled.

### 2.3 Sejda

- **Paid:** **$5 one-time Web Week Pass**, **$7.50/mo Web**, or
  **$63/yr Desktop+Web** (desktop week pass $7.95). Paid lifts caps to
  ~500 MB files, 100 OCR pages, multi-file tasks, long-running jobs.
- **Free (web, no signup):** **3 tasks/hour**, **50 MB** per file
  (200 pages on some tools), **1 file per task**, **10 OCR pages**,
  20-page conversions, 1 workflow — the most *transparently* capped
  free tier of the set. Free desktop app: 3 tasks/day.
- **Privacy mechanics:** web = their servers, deleted ~2h; desktop app
  processes locally (paid).
- **Where it hurts users:** anyone with a 60-page scan hits OCR/page caps
  instantly; hourly counters punish batch work.

### 2.4 PDF24 (Tools + Creator)

- **Paid:** **none for the tools** — "100% free thanks to advertising,"
  explicitly no artificial limits, no account, no seat licensing;
  **PDF24 Creator** (free Windows desktop app) does the same locally,
  offline, including for companies.
- **Free limits:** none advertised on tool usage. The costs are **ads on
  the website**, a utilitarian ad-supported design, and online tools
  processing on PDF24's EU servers (removed ≤1 hour after last use).
- **Verdict:** the most generous competitor and the hardest to out-free.
  Our differentiation must be privacy-by-architecture + ad-free +
  cross-platform browser access (Creator is Windows; FileBound runs on
  any device with a browser, incl. phones/tablets with guardrails).

### 2.5 Stirling-PDF (the open-source reference, not a typical SaaS rival)

- **Model:** open-core. Core (MIT-licensed portions; `proprietary/`,
  `saas/`, desktop and engine trees carry their own licences) is free
  to self-host: **hand-run tools free up to 5 users on your own server**
  (1 user on Stirling Cloud). **Team: $1/user/month or $10/user/year**
  (≤500 users) adds users, SSO (OIDC), S3/database storage, metrics.
  **Enterprise** (quoted): SAML, SCIM, audit logging, offline activation.
- **Metering:** automation/AI/API/MCP draw monthly units — **1,000/mo
  free**, 2,500 Team; when exhausted, *automated* processing pauses
  (manual tools keep working). One unit ≈ 25 pages or 5 MB (higher).
- **Form factor:** Docker/Kubernetes/JAR server, or desktop app (editor
  + most tools local, no account). Genuinely powerful: 50+ tools,
  pipelines, REST API, 40+ languages.
- **Where it hurts users:** setup. A non-technical user must run a
  server process; a hosted instance still receives their files. No
  zero-install, just-open-a-tab option aimed at casual users.
- **Our stance:** respect and reference it (we copied its *behaviours*,
  `PLAN.md` §1). FileBound is the casual-user, zero-install sibling —
  and a funnel: users who outgrow us are exactly Stirling's audience.

### 2.6 Context: Adobe Acrobat (not a target, but the price umbrella)

Reader is free (view/sign basics); meaningful editing/OCR/protection
starts at Acrobat Pro subscription pricing (well above all of the
above). Adobe's prices make every competitor here look "cheap" — and
make a credible free FileBound look remarkable. No direct confrontation
needed; we simply shouldn't claim Acrobat-class features (true text
editing, preflight) we don't have.

---

## 3. Feature-by-feature: our v1 vs. their paid tiers

Legend: ✅ included free · 💰 paid-only there · ⚠️ capped/limited there.
Every FileBound cell is ✅ by design — the point is that our *free* column
equals or beats their *paid* column on the v1 eight.

| Capability | iLovePDF | Smallpdf | Sejda | PDF24 | Stirling (self-host) | **FileBound v1** |
|------------|----------|----------|-------|-------|----------------------|------------------|
| Merge PDFs | ⚠️ free caps | ⚠️ daily | ⚠️ 3/hr, size/page caps | ✅ free (ads, server) | ✅ free (setup) | ✅ **unlimited, local** |
| Split / extract pages | ⚠️ | ⚠️ | ⚠️ | ✅ (ads, server) | ✅ | ✅ **unlimited, local** |
| Compress | 💰 best quality paid | 💰 strong = Pro | ⚠️ 3/hr free | ✅ (server) | ✅ (server, qpdf/optimizer) | ✅ **presets free** (engine: PLAN §1.3/§7) |
| Images → PDF | ⚠️ caps | ⚠️ | ⚠️ 5 MB/img free | ✅ (server) | ✅ | ✅ **unlimited, local** |
| Watermark | ⚠️/💰 by tool | 💰 Pro-leaning | ⚠️ caps | ✅ (server) | ✅ | ✅ **text+image, local** |
| Protect (password) | 💰/⚠️ | 💰 | ⚠️ tasks/hr | ✅ (server) | ✅ | ✅ **AES-256, local** |
| Unlock (known password) | ⚠️ | ⚠️ | ⚠️ | ✅ (server) | ✅ | ✅ **local** |
| Rotate / reorder / delete pages | ⚠️ | ⚠️ | ⚠️ | ✅ (server) | ✅ | ✅ **visual grid, local** |
| OCR | 💰 Premium | 💰 Pro | ⚠️ 10pp free / 100pp paid | ✅ (server) | ✅ (server; OCRmyPDF-grade) | ✅ **free, local** (honest quality notes, PLAN §1.8) |
| Daily/hourly task limits | ⚠️ | ⚠️ daily | ⚠️ 3/hr | ✅ none | ✅ manual unlimited | ✅ **none — there is no server to count on** |
| File-size caps | ⚠️ unpublished | ⚠️ (~25–100 MB by tool) | ⚠️ 50 MB free | ✅ none advertised | Bounded by *your* RAM/disk | ✅ **bounded only by your device** (warn, don't forbid) |
| Sign-up / account | Optional (pushed) | Optional (pushed) | Not for free web | Not required | Account on hosted; server admin for self-host | **Never — no accounts exist** |
| Ads | Free tier: yes | Free tier: yes | Free tier: yes | Yes (funding model) | None (self-host) | **None, ever** |
| Output watermark (ours) | None on core tools* | None on core tools* | None | None | None | **None** |
| File handling | Upload → server, ≤2h | Upload → server, ~1h | Upload → server, ~2h | Upload → EU server, ≤1h | Upload to *your* server | **No upload. No retention timer needed.** |
| Offline use | 💰 desktop app | 💰 desktop app | 💰 desktop app | ✅ Creator (Windows) | ✅ desktop app | ✅ **PWA in any modern browser** |
| Price to remove limits | $5–9/mo | ~$12–15/mo | $5/wk–$63/yr | $0 (ads) | $10/user/yr Team | **$0 — limits don't exist server-side because there's no server** |

\* Stated carefully: the big SaaS tools generally do **not** stamp their
brand into core-tool outputs on free tiers (that would be suicidal SEO);
watermark-style restrictions appear on *specific* tools/features and in
trial contexts (e.g. e-sign free allowances). Our claim is therefore not
"they watermark, we don't" — it's **no caps, no account, no ads, no
upload**, which is provably true for us and provably false for them.

### What "beats their paid version" means per tool (v1)

1. **Compress** — paid tiers sell you back your own file's quality
   settings. Ours: four DPI presets, batch, before/after sizes, free.
   Honest caveat carried from research: browser Ghostscript is slower
   than server Ghostscript; we show progress and never fake a result.
2. **Merge/Split** — competitors cap files/pages/tasks; ours caps at
   device memory with an early warning. Drag-order + ZIP output matches
   their paid UX.
3. **Images → PDF** — Sejda free caps images at 5 MB; ours only cares
   what the browser can decode (with transcode fallback).
4. **Watermark** — text+image, tiling, opacity, live preview, free batch
   of pages; paid rivals gate parts of this behind plans/quotas.
5. **Protect/Unlock** — AES-256 (not password-obfuscation theatre),
   owner + open passwords, permission toggles; unlock with the correct
   password locally. Their servers never see the password or the file —
   a claim *no* SaaS rival can copy without becoming us.
6. **Rotate & Reorder** — visual grid with delete/extract/rotate in one
   pass vs. multi-tool, multi-upload flows elsewhere.
7. **OCR** — the headline steal: Sejda free gives 10 pages, paid 100;
   iLovePDF/Smallpdf put real OCR behind Premium/Pro. Ours is uncapped
   by policy (bounded by patience × 3–8 s/page, stated honestly) and the
   images never upload. Quality below OCRmyPDF's server pipeline —
   disclosed, with `.txt` export as the always-good fallback.

---

## 4. Why we're hard to copy or out-compete (beyond "we're free")

"We're free" is copyable in an afternoon — PDF24 proves a free tier is
sustainable with ads. Our defensibility is architectural and trust-based:

1. **Privacy by architecture, not by policy.** Rivals promise "deleted
   within 1–2 hours." Policies can be revised, breached, subpoenaed, or
   misconfigured; a static site with no upload endpoint has *nothing to
   promise and nothing to leak*. Copying this means a SaaS rival
   abandoning its server business model, its per-task metering, and its
   upsell funnel. They won't — their paid tiers *are* the business.
   This is the moat: **our competitors cannot match our core claim
   without cannibalising themselves.**
2. **Zero marginal cost = zero pricing pressure.** No servers processing
   PDFs means no per-task COGS to recover. Limits on our side would be
   artificial self-sabotage, so we never need them — while rivals must
   meter free usage to protect paid conversion. Any price war favours
   the side with $0 cost to serve.
3. **Verifiable trust (open source).** Anyone can audit the code, run it
   locally, or self-host the static files. In a category where users
   upload payslips, contracts and medical PDFs, "don't trust us — check
   the code / check your network tab" is a stronger claim than any
   privacy-policy page. Our Phase-4 automated *no-upload* test and a
   public "verify it yourself" page turn this into product.
4. **Offline PWA = the desktop-app feature without the install.** Rivals
   paywall offline/local processing as a Premium desktop app (iLovePDF,
   Smallpdf, Sejda) or restrict it to Windows (PDF24 Creator). An
   installable browser PWA that works on a plane, a locked-down
   work laptop browser, or a phone — free — is structurally easy for us
   and awkward for them.
5. **No account, no ads, no retention = no dark side to regulate.**
   No user database means nothing to breach; no upload logs means no
   data-minimisation homework (GDPR etc. becomes trivially satisfiable:
   we hold no personal data at all). For schools, clinics, lawyers and
   employers with device policies, "files never leave the machine" is
   often the *only* approvable option — a segment SaaS rivals can't
   serve credibly.
6. **Speed of iteration on the long tail.** A static site + pure-function
   core (`ArrayBuffer → ArrayBuffer`) lets us add a tool/language/format
   without server deploys, queues, or abuse monitoring that eats SaaS
   roadmaps. Stirling proves community breadth wins eventually; we aim
   for the casual-user slice of the same lesson.
7. **Honest limits as a brand.** We publish what OCR/compress *can't* do
   (rasterisation, speed, WinAnsi fallback) instead of hiding caps
   behind "Limited." In a market trained to expect a paywall ambush,
   radical plainness is differentiating — and it compounds with the
   open-source transparency above.

### What we deliberately will *not* claim

- Not "more features than Stirling" (false — server tools win there).
- Not "better OCR than OCRmyPDF servers" (false — see PLAN §1.8).
- Not "unlimited" without the device-bound qualification.
- No invented competitor watermarks/caps: every number in §2–3 traces to
  a vendor page or dated comparison (late 2026 snapshot). If we publish
  comparisons, we re-verify the week we publish.

---

## 5. Go-to-market sketch (for launch, details with you later)

- **SEO wedge:** one static, keyword-titled page per tool (the pdftools
  pattern) targeting long-tail "X pdf — no upload / no sign-up" intent,
  where our claim is literally true and theirs isn't.
- **Trust wedge:** privacy page with a 60-second "open DevTools → Network
  → do a task → nothing uploaded" recipe + screenshots; open-source repo
  linked from every tool page footer.
- **Referral wedge:** teams/schools/clinics who *cannot* allow uploads —
  they become distributors because we pass their IT/data rules by design.
- **No paid acquisition, no paid APIs:** community (GitHub, Reddit
  r/selfhosted-adjacent, Product Hunt-style launches) and search only.

## 6. Risks to the strategy

| Risk | Response |
|------|----------|
| PDF24 stays free+unlimited and users accept ads/uploads | We don't fight on price; we fight on privacy/offline/no-ads (§4.1). If users don't care, we lose honestly — that's the bet. |
| A rival ships a client-side mode | Possible (Stirling desktop trends local). Our defence: first-mover trust + PWA polish + open-source community; architecture moat buys time, not eternity. |
| Browser/device limits frustrate big-file users | Warnings + chunked processing (PLAN §1.9); position as "everyday PDFs, instantly" not "500-page preflight". |
| AGPL compress decision delays the best engine | Canvas fallback keeps launch honest; licence call is yours (PLAN §7). |
| Licence/compliance slip on bundled WASM/fonts | Phase-4 release gate: third-party notices audit before launch. |

---

**Bottom line:** iLovePDF and Smallpdf sell relief from their own caps;
Sejda sells relief by the week; PDF24 sells your attention to advertisers
while your file sits on their server for an hour; Stirling sells power
to people who can run a server. FileBound sells nothing — it removes the
upload, the account, the ads and the counter in one move, and lets users
verify that removal themselves. That is a position none of them can copy
without becoming a different company.
