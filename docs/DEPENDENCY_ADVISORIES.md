# Dependency advisories

What `pnpm audit` reports, what was fixed, and why anything left over is acceptable. Update this file whenever an
upgrade or override changes the picture.

Last checked: December 22, 2026 (issue #593).

| | Low | Moderate | High | Total |
|---|---|---|---|---|
| `pnpm audit` before #48 | 7 | 27 | 28 | 62 |
| `pnpm audit` after #48 | 0 | 3 | 0 | 3 |
| `pnpm audit --prod` (before and after) | 0 | 0 | 0 | 0 |
| `pnpm audit` on Nov 17, before #357 | 0 | 5 | 1 | 7, with 1 critical |
| `pnpm audit` after #357 | 0 | 3 | 1 | 4 |
| `pnpm audit --prod` before #357 | 0 | 2 | 0 | 2 |
| `pnpm audit --prod` after #357 | 0 | 0 | 0 | 0 |
| `pnpm audit` on Dec 1, #431 | 0 | 3 | 1 | 5, with 1 critical (skipped until fixed, below) |
| `pnpm audit` after #431, Dec 6 | 0 | 5 | 1 | 6 |
| `pnpm audit --prod`, Dec 6 | 0 | 0 | 0 | 0 |
| `pnpm audit --prod`, Dec 16, before #583 | 0 | 2 | 0 | 2 |
| `pnpm audit --prod` after #583 | 0 | 0 | 0 | 0 |
| `pnpm audit` after #583, Dec 16 | 0 | 5 | 1 | 6 (unchanged since Dec 6) |

## Read this first: `--prod` does not cover everything that ships

`pnpm audit --prod` only looks at `dependencies`. vinext, `@vitejs/plugin-rsc` and `react-server-dom-webpack` are
`devDependencies`, but parts of them are bundled into the Worker in `dist/server`, for example React's Server
Functions decoder (`decodeReply`). When triaging an advisory in one of these three packages, treat it as production
until the built Worker shows otherwise. Search `dist/server` for code from the package.

vinext also vendors some dependencies inside its own `dist/deps` folder (image-size from 1.0.0-beta.6 on).
`pnpm audit` cannot see vendored copies, so a vinext upgrade can make an advisory disappear without fixing it. Check
`node_modules/vinext/dist/deps/.pnpm/` after any vinext upgrade.

## What #48 fixed

One package per commit, each followed by `pnpm test`, `pnpm typecheck` and `pnpm build`. The browser walkthrough
(`pnpm e2e`) was run after the vite upgrade and again at the end.

| Change | How | Advisories fixed |
|---|---|---|
| eslint 9.39.4 → 9.39.5 | patch upgrade; pulls js-yaml 4.1.1 → 4.3.2 | js-yaml: 3 high, 1 moderate |
| brace-expansion 1.1.14 → 1.1.21 | lockfile refresh inside minimatch 3's existing `^1.1.7` | brace-expansion: 5 high, 1 moderate (1.x copy) |
| brace-expansion 5.0.6 → 5.0.12 | override `brace-expansion@5` (patch) | brace-expansion: 5 high, 1 moderate (5.x copy) |
| wrangler 4.92.0 → 4.154.0 | minor upgrade; miniflare now ships undici 7.30.1, ws 8.21.0 | (counted with the next row) |
| @cloudflare/vite-plugin 1.37.1 → 1.66.0 | minor upgrade, the release paired with wrangler 4.154.0 | undici: 10 high, 14 moderate, 5 low; ws: 1 high, 1 moderate; esbuild (Windows dev server): 1 low |
| vite 8.0.13 → 8.1.6 | minor upgrade, smallest release with every fix | vite: 1 high, 5 moderate, 1 low |
| react, react-dom, react-server-dom-webpack 19.2.6 → 19.2.8 | patch upgrade; the three must match | react-server-dom-webpack: 1 high (ships in the Worker) |
| image-size 2.0.2 → 2.0.4 under vinext | override `vinext>image-size` (patch) | image-size: 2 high |
| fflate 0.7.4 → 0.7.5 | lockfile refresh inside `@shuding/opentype.js`'s existing `^0.7.3` | fflate: 1 moderate |

Notes for reviewers:

- **React is a production dependency.** It is the only runtime change. `react-server-dom-webpack` 19.2.8 has a peer
  requirement of react and react-dom ^19.2.8, and the advisory affects code that ships, so all three moved by one patch.
- **wrangler is also the deploy tool.** The Deploy workflow runs it for the pre-deploy backup export, the D1 migrations
  and the deploy. The workflow itself is unchanged. Since 4.117 every wrangler 4.x release uses miniflare 5 (a
  pre-release version that wrangler pins itself); miniflare only runs the local dev server and the e2e walkthrough. Watch
  the first Deploy run after merging.
- wrangler 4.154.0 lists `@cloudflare/workers-types` ^5 as an optional peer. The repo keeps 4.x for its own typecheck.
  wrangler does not need it at runtime, so `pnpm peers check` shows this one warning. Moving to workers-types 5 is a
  separate major upgrade.
- vite 8.1 brings rolldown 1.1.5, which bundles the Worker, so the chunk layout in `dist/server` changed.
- vinext was not upgraded. From 1.0.0-beta.6 to 1.3.0 it vendors the vulnerable image-size 2.0.2 inside its own
  `dist`. The first release that ships a fixed copy (1.3.1) needs React 19.3 and changes production caching
  behaviour. That is a framework upgrade with its own testing, not a dev-tooling patch. The override fixes the
  advisory today.

### Overrides added (in `pnpm-workspace.yaml`)

| Override | Why | Remove when |
|---|---|---|
| `'brace-expansion@5': 5.0.12` | minimatch 10 allows `^5.0.5`, but `pnpm update` keeps 5.0.6 | typescript-eslint pulls a minimatch that requires brace-expansion ≥ 5.0.12 |
| `'vinext>image-size': 2.0.4` | vinext 1.0.0-beta.5 pins exactly 2.0.2 | vinext is upgraded (from beta.6 on it no longer depends on image-size; it vendors it) |

Both are patch-level, same major as the dependent asks for. pnpm applies the overrides in `pnpm-workspace.yaml`. The
`overrides` block in `package.json` uses npm's format and was left unchanged; for example, it still says fast-uri 3.1.8
while 3.1.9 is installed.

## What #357 fixed (November 17, 2026)

Advisories published after the last check. The checks failed on the two Next.js ones; the critical one was found by
running `pnpm audit` without `--prod`.

| Change | How | Advisories fixed |
|---|---|---|
| react, react-dom, react-server-dom-webpack 19.2.8 → 19.2.9 | patch upgrade; the three must match | [GHSA-xqc2-xf4c-x3h3](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3), **critical**: unauthenticated remote code execution in React Server Components (ships in the Worker) |
| next 16.4.3 → 16.4.6 | patch upgrade | [GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h) and [GHSA-vc7v-qv4w-wrv8](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8), moderate: cache leaks with `'use cache'`, which the app does not use |

- Each was followed by `pnpm test`, `pnpm typecheck` and `pnpm build`; the browser walkthrough ran in the checks.
- The checks now also run `pnpm audit --audit-level critical` over every dependency, because `--prod` cannot see
  `react-server-dom-webpack` (see "Read this first" above). A critical advisory anywhere fails the checks; triage it
  the same day.

## What #431 fixed (December 6, 2026)

| Change | How | Advisory fixed |
|---|---|---|
| cross-spawn 7.0.6 → 7.1.2 (via eslint 9.39.5 and eslint-config-next) | override `'cross-spawn@7': 7.1.2` in `pnpm-workspace.yaml`, once 7.1.2 had passed `minimumReleaseAge` (7 days) | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), **critical**: command injection on Windows when spawning batch files |

- From December 1 to 6 the advisory was skipped with `auditConfig.ignoreGhsas`, which Justin approved (#431): only the
  linter uses cross-spawn, lint is not part of CI or the build, and the fix was younger than `minimumReleaseAge`. The
  skip and the `auditConfig` block are removed, so every advisory fails the checks again.
- Remove the override once eslint itself requires cross-spawn 7.1.x or later.
- Followed by `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm audit --prod` and `pnpm audit --audit-level critical`.

## What #583 fixed (December 16, 2026)

| Change | How | Advisory fixed |
|---|---|---|
| semver 7.8.5 → 7.8.6 (via next > sharp) and semver 6.3.1 → 6.3.2 (via next > styled-jsx > @babel/core) | overrides `'semver@7': 7.8.6` and `'semver@6': 6.3.2` in `pnpm-workspace.yaml`; both were published November 2, past `minimumReleaseAge` | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), moderate: regular expression denial of service in range parsing |

- Published on December 16, it failed `pnpm audit --prod` on every branch until fixed.
- The lockfile change is only these two semver versions. Remove the overrides once sharp and @babel/core require the
  fixed versions.
- Followed by `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm audit --prod` (none) and `pnpm audit` (unchanged:
  5 moderate and 1 high, all dev-only, below).

## What #593 fixed (December 22, 2026)

| Change | How | Advisory fixed |
|---|---|---|
| vite 8.1.6 → 8.1.7 (devDependency) | patch upgrade of the pinned version in `package.json`; 8.1.7 was published November 9, past `minimumReleaseAge`. It brings its own bundler, rolldown 1.1.5 → 1.1.8, and rolldown's bindings and `@napi-rs/wasm-runtime`; nothing else changed | [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), **critical**: a network-exposed Vite development server permits remote code execution |

- Published on December 22, it failed `pnpm audit --audit-level critical` on every branch until fixed.
- It concerns Vite's development server only when it listens on a network (`--host`). The production Worker is built
  with Vite but never runs its dev server, so the live site was not exposed. `pnpm dev` listens on localhost.
- Because rolldown builds the Worker, the upgrade was followed by `pnpm test`, `pnpm typecheck`, `pnpm build`, both
  browser walkthroughs (`pnpm e2e` and `pnpm e2e:payments`), `pnpm audit --prod` (none) and `pnpm audit` (unchanged:
  5 moderate and 1 high, all dev-only, below).

## What remains (5 moderate and 1 high, all dev-only; checked December 6, 2026)

| Advisory | Package and path | Why it is acceptable | Fixed by |
|---|---|---|---|
| [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99): any website can read responses from esbuild's development server | esbuild 0.18.20 via drizzle-kit 0.31.10 → @esbuild-kit/esm-loader → @esbuild-kit/core-utils | The flaw is in esbuild's `serve` API. @esbuild-kit only calls `transform`/`transformSync` to load the Drizzle config when someone runs `pnpm db:generate` locally. No server is started, and nothing from drizzle-kit is in the Worker. | Blocked. drizzle-kit 0.31.11, the newest stable release, still depends on @esbuild-kit. An override from 0.18 to 0.25 would cross breaking 0.x versions. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249): minimatch DoS through glob pattern amplification | minimatch 10.2.5 via eslint-config-next → typescript-eslint → @typescript-eslint/typescript-estree | Only the linter uses it, on glob patterns written in this repo. Lint is not part of CI or the build. | Blocked. The fix is minimatch 11 (a major), and the newest typescript-estree (8.72.1) still asks for `^10.2.2`. |
| [GHSA-wx4j-mvgx-mqwp](https://github.com/advisories/GHSA-wx4j-mvgx-mqwp): Satori-generated SVG has improper escaping | satori 0.16.0 via vinext 1.0.0-beta.5 → @vercel/og 0.8.6 | Satori backs `next/og` (`ImageResponse`). The app never imports `next/og`, so satori is never loaded and is not in the Worker bundle. | A vinext upgrade (1.0.0-beta.13 and later use @vercel/og 1.0.3 with satori 0.33.5). An override from 0.16 to 0.33 would cross breaking 0.x versions. |
| [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) (high): ws memory exhaustion through unbounded automatic pong responses | ws 8.21.0 and 8.22.0 via miniflare and @cloudflare/vite-plugin (wrangler, `pnpm dev`) | Only the local development server and wrangler use ws; the Worker that ships has no ws code (`dist/server` checked Dec 6). An attacker would need to reach a developer's local server. | wrangler and @cloudflare/vite-plugin moving to ws 8.23 or later; upgrade them one at a time when they do |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4): minimatch.escape() output can match more or less than the literal | minimatch via eslint-config-next → eslint-plugin-import (lint only) | Only the linter uses it, and lint is not part of CI or the build. | eslint-config-next moving to a fixed minimatch |
| [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44): terser can leak input sourcemap sourcesContent | terser 5.47.1 via webpack's terser-webpack-plugin (react-server-dom-webpack, @vitejs/plugin-rsc) and vite's optional minifier | The build does not use terser (no `minify: 'terser'`; `dist/server` has no terser output), and the code is public in this repository anyway. | vite and webpack moving to terser 5.51.3 or later |

## Other follow-ups noticed

- eslint 9.x is end-of-life (pnpm marks 9.39.5 deprecated). eslint 10 is a major upgrade with flat-config changes.
- `pnpm lint` reports 345 existing findings on `main`. Lint is not part of CI.

## Checking again

```sh
pnpm install --frozen-lockfile
pnpm audit                 # everything, including dev tooling
pnpm audit --prod          # what CI checks
pnpm why <package>         # which top-level dependency pulls a package in
```

Upgrade one package at a time, as CLAUDE.md says, and rerun `pnpm test`, `pnpm typecheck` and `pnpm build` after each
one. For vite, vinext, wrangler or the Cloudflare plugin, also run the walkthrough on free ports, for example
`E2E_PORT=8911 E2E_AUTH_PORT=54911 E2E_USAW_PORT=54921 pnpm e2e`.
