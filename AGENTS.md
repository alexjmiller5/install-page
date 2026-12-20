# AGENTS.md

Install Page: the shared over-the-air install page for signed iPhone builds,
at https://install-page.nqipomyrjb.workers.dev/. Callers upload an .ipa; the
page lists one entry per bundle id (newest upload wins, 48 h expiry unless the
upload names a later signing expiry, capped at 400 days); Safari on the phone
taps Install.

## Project contract

- Owned resources: Worker `install-page`, R2 bucket `install-page-builds`
  (binding `BUILDS`, one object `builds/<bundle id>` per app, metadata on the
  object), Access apps `install-page` and `install-page - public assets`,
  vault `Install Page` with the `install-page-ci` deploy credential.
- All auth is Cloudflare Access, the Worker has none. Alex signs in by
  email; each machine caller gets its own Access service token
  (`scripts/cf-access.py --service-token "install-page - <caller>"`,
  repeatable, rerun with the full list), stored in the caller's own vault.
  Current callers: `install-page - AI Agent` (AI Agent vault item
  `4traubnrpxfcap5futs6ooykvq`, used by agents running `just ota`).
- Approved shared service (2026-12-19): consumers are the iOS app repos'
  `scripts/ota-install.py` (from the `ios-app` template). Revoking one
  caller's service token touches only that caller; deleting this project
  removes phone installs for every consumer.
- API: `POST /api/builds` (body = .ipa, headers `X-Bundle`, `X-Version`,
  `X-Build`, `X-Title` URL-encoded, optional `X-Expires` ISO time) returns
  the entry; `DELETE /api/builds/<bundle>`; files at
  `/b/<bundle>/<per-upload token>/{manifest.plist,app.ipa}` (no query string:
  iOS ignores manifest URLs with one). Workers cap request bodies at 100 MB.
- The file paths `/b/*` bypass Access (the iOS installer sends no Access
  cookie), so the per-upload token in the path is their only guard. Rerun
  Access as `cf-access.py --name install-page --domain <host> --email <owner>
  --pwa --public-path '/b/*' --service-token ...` (a bare `/b/` does not
  match subpaths).

## Architecture rules

- **Backend logic that exists to serve this site lives HERE** as SvelteKit
  server routes (`+page.server.ts`, `src/routes/api/*/+server.ts`) — it all
  compiles into the one Worker. Do not create a separate backend for form
  handling, D1 reads, or thin API glue.
- **Secrets are read via `requireSecret()` in `src/lib/server/env.ts`**
  (`$env/dynamic/private`), never `platform.env`. `platform.env` in dev only
  sees `.dev.vars` and wrangler `vars` - not the process env - so code that
  reads secrets off it gets `undefined` under `just dev`'s `op run`. The
  `$env/dynamic/private` seam is what makes one code path work for both
  `op run` locally and the Worker's secret bindings in production. Bindings
  (D1, R2, KV) stay on `platform.env`.
- **Calling another of the account's workers.dev Workers** (a scoped
  service API such as Life Data) over `fetch()` fails with Cloudflare error
  1042 unless `wrangler.jsonc` sets
  `"compatibility_flags": ["global_fetch_strictly_public"]`.
- Heavier Python work (AI pipelines, scraping, long jobs) does NOT belong
  here — that's Modal or the mac mini (see the `infra` skill).
- Bindings (D1, R2, KV, cron triggers) are declared in `wrangler.jsonc` —
  that file IS the IaC. Access them via `platform.env` (typed in
  `worker-configuration.d.ts`; regenerate with `bun run gen`).
  - Resources wrangler references but doesn't create are provisioned by
    idempotent ensure-scripts that read the declaration straight from
    `wrangler.jsonc`: **`scripts/cf-r2.py`** creates any missing bucket named
    in `r2_buckets`, **`scripts/cf-d1.py`** any missing database in
    `d1_databases` (then tells you the `database_id` to paste; schema lives
    in `migrations/*.sql`, applied by CI with
    `wrangler d1 migrations apply <name> --remote` before the deploy step),
    **`scripts/cf-queues.py`** any missing queue named under
    `queues.producers` / `queues.consumers` / their `dead_letter_queue`s
    (`wrangler deploy` does not create queues - it fails on a missing one),
    **`scripts/cf-kv.py`** any missing KV namespace in `kv_namespaces`
    (title `<worker name>-<binding lowercased>`; paste the id it reports).
    All four take `--dry-run` / `--parse-only` and never delete. Delete the
    script for a resource kind the site doesn't use. Local dev needs no
    provisioning — miniflare fakes bindings in `.wrangler/state/`.
- **Zone/edge config that wrangler DOESN'T manage — HSTS, WAF/rate-limit
  rules, DNS records, Access policies — is declarative-via-SCRIPTS, never
  Terraform.** When a site needs one, add an idempotent `scripts/cf-*.py`
  (reads the CF API token + zone id from 1Password, PUT/PATCHes the setting)
  plus a `just cf-*` recipe. The script IS the declarative source of truth —
  the intended settings read straight off it. Terraform is overkill for
  Cloudflare and drags back state files. Don't scaffold this until a site
  actually needs it. (See the `infra` skill.)
- Scheduled work attached to this site → [`triggers.crons`](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
  in wrangler.jsonc (free) — though Modal cron is the house default for
  standalone jobs.
- **Who is this site for? That picks the auth, and it is not a close call:**
  - **Just Alex, or a handful of named people** (internal dashboards, admin
    panels, personal tools) → **Cloudflare Access**. It runs at the edge
    BEFORE the Worker, so unauthorized requests never execute or bill, and
    the app itself stays auth-free - no login UI, no session table, no user
    model. Free ≤50 users.
  - **Real end users signing themselves up** → **Better Auth** in the Worker
    (D1 as the auth DB). Only when accounts are a product feature.
  - Never roll custom auth, and never reach for Better Auth to gate a
    personal-only app - a user table for an audience of one is the
    definition of overkill.
  - **Tailnet-only access is not achievable at Cloudflare** - tailnet IPs
    never reach CF's edge and cellular is CGNAT, so there is nothing to
    allowlist. Don't try. Access with a 1-month session is the closest thing
    to "just let me in": you log in once, then it's invisible for a month.
    (A dashboard that genuinely only ever needs to be reachable from the
    tailnet doesn't belong on CF at all - that's `tailscale serve` on the
    mac mini.)
- Provision Access with **`scripts/cf-access.py`** (idempotent, same
  declarative-via-script rule as above - never the dashboard):

  ```bash
  scripts/cf-access.py --name <site> --domain <site>.example.com --email you@example.com
  ```

  Repeat `--email` per person, `--domain` per hostname (add
  `'*-<site>.<subdomain>.workers.dev'` to cover Workers preview URLs too).
  `--dry-run` prints the plan without touching anything. Re-running
  converges - it is the source of truth for who can reach the site.
  - Human browser sign-in defaults to a Cloudflare account or email one-time
    PIN, with a one-month application session. Enable both methods to let
    the same browser reuse an eligible organization sign-in across apps.
  - Machine callers (CI smoke tests, cron pokes) use Access **Service
    Tokens** (`CF-Access-Client-Id`/`CF-Access-Client-Secret` headers), not
    a human policy.
  - **Every private site is also a homescreen app** (the template ships the
    manifest, icons, and iOS metas - see Site basics), and its manifest and
    apple-touch-icon are fetched WITHOUT cookies, so Access blocks them and
    the iOS icon degrades to a letter monogram. Always pass **`--pwa`** for a
    private site - it adds a second Bypass app covering exactly those asset
    paths (non-sensitive; everything else stays protected). `app.html`
    already carries `crossorigin="use-credentials"` on the manifest `<link>`;
    after a change, delete + re-add the homescreen app (iOS snapshots the
    icon at add-time). `--public-path /api/foo` (repeatable) adds more
    cookie-less paths to that bypass app - a machine-polled status flag, a
    webhook.
  - A machine caller that needs THROUGH Access (a job pushing data, a poller
    that must read protected routes) gets an Access **service token**, not
    an app-level secret: `--service-token "<site> - <caller>"` creates it
    once (client id + secret printed ONCE - store them in the caller's own
    1Password vault, e.g. the machine vault) and attaches it as a
    `non_identity` policy. The caller sends `CF-Access-Client-Id` /
    `CF-Access-Client-Secret` headers; the app still has zero auth code.

## Credentials and resource ownership

- Each project owns its Worker, storage resources, project vault and CI
  credential. Record owned resources and approved service APIs here during
  setup. Access another app's data through its scoped service API, not that
  app's backing database or bucket credentials.
- Set `NAME` to the project slug. Create the empty Worker first using
  operator access. `scripts/provision.py` resolves its stable tag and mints
  an account API token named `<slug>-deploy` with Individual Workers Editor
  on that Worker alone. Missing Workers fail closed. Select the account with
  `CLOUDFLARE_ACCOUNT_ID` when the operator sees multiple accounts.
- `CF_PROVISION_TOKEN` optionally supplies the operator's minting credential;
  otherwise the provisioner reads the operator's configured 1Password item.
  The operator credential stays outside the project's CI/runtime secrets.
- Existing D1/R2 bindings do not inherently need direct storage permissions
  on the deployment token. Add permissions only for operations the project
  actually performs, such as D1 migrations. Restrict any necessary zone
  permissions to the project's zone; Wrangler may need Workers Routes Read
  to inspect routes during a Custom Domain deployment. Occasional DNS,
  Access, storage creation and zone administration use separate operator
  credentials kept outside the vault read by CI.
- Provisioning always mints a distinct token and leaves existing tokens
  active. Store the replacement, deploy with it, verify the required
  operation and a harmless denied operation, then retire the predecessor
  by provider ID. Never delete a working token to reuse its display name.
- Credential checks use fake HTTP only:
  `uv run --with httpx python scripts/test_provision.py`.

## Stack

Bun (never npm) · SvelteKit + Svelte 5 runes · Tailwind v4 ·
shadcn-svelte (+ bits-ui) · vitest · prettier. Config note: there is no `svelte.config.js` — adapter and compiler
options live in `vite.config.ts` inside the `sveltekit()` plugin.

## UI conventions

- **Components: shadcn-svelte** (styled copy-paste over the Bits UI headless
  layer). The core set lives in `src/lib/components/ui/` — that code is OURS:
  edit it freely, restyle it, never treat it as a vendored dependency. Add
  more with `bunx shadcn-svelte@latest add <component>` (config in
  `components.json`; zinc base, `nova` style). Behavior/a11y fixes arrive via
  `bun update bits-ui` — the styling layer never auto-updates.
- ALL design tokens (colors, fonts, spacing, radii) go in the `@theme` block
  in `src/routes/layout.css`. Components consume tokens, never raw values.
  shadcn-svelte's semantic tokens (`--primary`, `--radius`, …) are defined in
  the `:root`/`.dark` blocks there — retheme a project by editing those, not
  the component files.
- Icons: Tabler ONLY, via `@tabler/icons-svelte` (already a dependency; browse
  at tabler.io/icons or icones.js.org) — never emojis or generic unicode.
  Import as components: `import { IconChevronRight } from '@tabler/icons-svelte'`.
  shadcn-svelte components render Lucide internally (`@lucide/svelte` stays a
  dependency for that) — same 24px/2px visual language, so the UI still reads
  as one icon set. Full standard in the global `icons` skill.

## Site basics (SEO, titles, favicon, https)

- **Every route renders `<Seo title description [image]>`**
  (`src/lib/components/seo.svelte`) - it emits the title, meta description,
  Open Graph, and twitter-card tags in one place. Head basics live on pages,
  not the layout - a layout title duplicates when a page adds its own. Give
  `image` a 1200x630 banner path once the site has one (link unfurls in
  iMessage/Slack/Discord depend on it).
- **Favicon: required, designed per the `icons` skill** ("A project's own
  icon": subject + function, composed from the sets, never stock). Replace
  `src/lib/assets/favicon.svg` as the source artwork. The homepage
  advertises the generated 192×192 `/icon-192.png` for tabs and Google
  Search. Keep its URL stable and publicly crawlable on public sites.
  Preview a circular crop at 16-32 px on light and dark backgrounds. Use
  a full-bleed background in the brand palette so the crop has no white
  padding or halo. The template placeholder must be replaced before launch.
  [Google Search favicon guidance](https://developers.google.com/search/docs/appearance/favicon-in-search)
- **`static/robots.txt`** ships allow-all; **`static/llms.txt`** describes
  the site for LLM crawlers - fill its CHANGEMEs alongside the titles.
- **Homescreen install is baked in**: `static/manifest.webmanifest`
  (fill name/short_name, colors match the background tokens),
  `static/icon-192.png` + `icon-512.png` + `apple-touch-icon.png` (180), and
  the iOS metas in `app.html` (`apple-mobile-web-app-title` CHANGEME). After
  the source artwork is final, `scripts/generate-icons.sh [bg] [glyph-scale]` renders all three
  PNGs from it (macOS sips, zero deps) - give the favicon's strokes/
  fills explicit attributes, a rasterizer ignores its `<style>` rules.
  Shipping the placeholders to prod is a bug, same as the favicon. Private
  site → `cf-access.py --pwa` so iOS can fetch the icon (above).
- **Mobile is a first-class viewport**: every page must work at 390px wide -
  no horizontal scroll, tap targets ≥ 40px, `flex-wrap` control rows, tables
  and wide content scroll inside their own container. Check with a
  390-wide screenshot before calling a page done (dashboards: the
  `dashboards` skill's mobile rules).
- **theme-color** metas in `src/app.html` (light + dark) - match them to the
  site's background tokens in `layout.css`. Use one unconditional favicon
  palette that reads on both backgrounds.
- **Error page**: `src/routes/+error.svelte` renders 404/500 with the site's
  theme tokens - restyle it with the site, don't delete it.
- **Version label**: `+layout.svelte` shows `v<version>` in small muted text
  in the bottom-right corner, read from package.json via `src/lib/version.ts`
  (the single version source, `semver` skill) - public version only, no build
  hashes or environment details. Keep it when restyling; move it into a
  settings page or footer if the site grows one.
- **http → https** is a 301 in `src/hooks.server.ts` (skipped in dev) - works
  on any domain with zero zone config. The same hook sets baseline security
  headers (nosniff, Referrer-Policy, Permissions-Policy); CSP stays
  per-site. Zone-level HSTS, if a site wants it, follows the
  `scripts/cf-*.py` convention above.
- **www → apex** is NOT in the hook: it is a Cloudflare Single Redirect
  installed by `scripts/cf-redirect.py --zone <apex>` (runs before the
  Worker, so www never reaches app code). Run it whenever a site attaches a
  `www` hostname. One public origin is load-bearing: anything built from
  the request origin - an OAuth `redirect_uri`, the canonical tag, the
  analytics cookie - forks silently when www is served as a second site,
  and OAuth providers refuse the unregistered callback outright.

## Commands

Standard verb set (see global AGENTS.md) — the justfile is the interface,
not a script catalog; one-offs go in `scripts/` and run directly.

| Command                   | Purpose                                                        |
| ------------------------- | -------------------------------------------------------------- |
| `just dev`                | Dev server (secrets injected via op)                           |
| `just test`               | vitest                                                         |
| `just check` / `just fmt` | wrangler types + svelte-check + prettier / auto-fix            |
| `just build`              | Production build                                               |
| `just logs`               | `wrangler tail` on the deployed Worker                         |
| `just deploy`             | test + build + `wrangler deploy` — CI's job, not yours (below) |

**Deploying = commit + push to `main`.** The GHA deploy workflow runs tests,
syncs secrets, and deploys — never run `just deploy` locally unless there's a
legitimate stated reason (e.g. CI itself is broken): local deploys ship code
that isn't in git, and the next push silently reverts it. After pushing,
verify the run with the gh CLI (`gh run watch <id> --exit-status`; on failure
`gh run view <id> --log-failed`) — never assume the deploy succeeded.

## TDD

Write the test first (`*.spec.ts` next to the code, or `src/**/*.svelte.spec.ts`
for components), then the code.
