# a-identity (frontend)

The React app that serves **two surfaces out of one bundle**.

1. The **public site**: the home page, the checks, the proof pages, the network pages, the blog and the company pages.
   Anyone can use it without an account.
2. The **`/app` console**, where a human registers an agent, funds it, sets its limits, and watches what it spends.

React 19 + Vite 8, react-router-dom 7, Tailwind v4, framer-motion, viem, zustand. There is no server component and no
meta-framework: the browser gets a single-page app, and crawlers get a committed prerendered snapshot of the public
routes in the sitemap (see [Build pipeline](#build-pipeline)).

Live data comes from the backend in `../mcp`, and on a few pages straight from a chain's RPC. In production the backend
calls are same-origin and `vercel.json` proxies them, so an ad blocker that drops `*.onrender.com` cannot make a live
backend look offline. See [`lib/mcpBase.ts`](lib/mcpBase.ts).

## Routes

Every route is declared in one place, [`App.tsx`](App.tsx). `Landing` is imported eagerly because it is the page
almost everyone arrives on. Every other page goes through [`lib/lazyPage.tsx`](lib/lazyPage.tsx): it has its own file,
like `React.lazy`, but a page whose file is already here renders at once, without the empty fallback.

`App.tsx` also answers two questions about an address:

- `App.load(pathname)` fetches the file of the page there. [`main.tsx`](main.tsx) waits for it before it hydrates a
  saved page, so the page does not go empty for a moment.
- `pageAt(pathname)` gives the page movement the way to fetch a public page before it moves there. It returns null for
  the console, the sign-in, a redirect and an unknown address.

### Public site

All of these stand inside [`SiteFrame`](components/site/SiteFrame.tsx), which mounts the one bar
([`SiteHeader`](components/site/SiteHeader.tsx)) once, so the bar stays while pages change.

| Path | File | Notes |
| --- | --- | --- |
| `/` | [`routes/Landing.tsx`](routes/Landing.tsx) | The only page in the entry chunk |
| `/check`, `/check/arbitrum`, `/check/robinhood` | [`routes/ChainCheck.tsx`](routes/ChainCheck.tsx) | The free check on one chain. `/check` is the front door: Arbitrum One until a network is picked. `?q=` runs it on load. An old link with an Algorand address or a bare domain moves to `/check/algorand` (`lib/check-query.ts`) |
| `/check/celo` | [`routes/CeloCheck.tsx`](routes/CeloCheck.tsx) | The paid check on Celo mainnet: the visitor's own wallet signs one x402 payment |
| `/check/algorand` | [`routes/Check.tsx`](routes/Check.tsx) | The Algorand check and its paid checks |
| `/stellar` | [`routes/Stellar.tsx`](routes/Stellar.tsx) | The passkey vault, run by the visitor. `?network=testnet` picks the test side |
| `/stellar/readiness` | [`routes/StellarReadiness.tsx`](routes/StellarReadiness.tsx) | The list of what stands between the Stellar vault and real money, item by item. Static: the rows and their status are in `lib/stellar-readiness.ts`, the page's own words in `lib/stellar-readiness-words.ts`. A link to one row opens the fold around it |
| `/status` | [`routes/Status.tsx`](routes/Status.tsx) | What answers right now, asked live when the page opens. The reads are in `lib/status.ts`, the words in `lib/status-words.ts` |
| `/proof`, `/proof/:rail` | [`routes/ProofIndex.tsx`](routes/ProofIndex.tsx), [`routes/ChainProof.tsx`](routes/ChainProof.tsx) | The index over every rail; the artifact ledger of one rail (mints, deploys, addresses) |
| `/celo-proof`, `/celo-payment` | [`routes/CeloProof.tsx`](routes/CeloProof.tsx), [`routes/CeloPayment.tsx`](routes/CeloPayment.tsx) | The Celo x402 settlement log; Celo payments. The second is not in the sitemap, so not prerendered |
| `/faq` | [`routes/Faq.tsx`](routes/Faq.tsx) | All of `lib/faq.ts` plus the home page's questions. Every question has its own address (`/faq#what-does-it-cost`) |
| `/blog`, `/blog/:slug`, `/tr/blog`, `/tr/blog/:slug` | [`routes/Blog.tsx`](routes/Blog.tsx), [`routes/BlogPost.tsx`](routes/BlogPost.tsx) | Content from `lib/blog.ts`. Each translation has its own crawlable URL |
| `/roadmap` | [`routes/Roadmap.tsx`](routes/Roadmap.tsx) | Data from `lib/roadmap.ts`, which also generates the root `ROADMAP.md` |
| `/privacy`, `/terms`, `/tr/privacy`, `/tr/terms` | [`routes/Privacy.tsx`](routes/Privacy.tsx), [`routes/Terms.tsx`](routes/Terms.tsx) | The legal pages, in English and Turkish. Privacy says what the code does, so a change to what we send or store changes it too. The words are in `lib/legal/`, the page they share in `components/legal/` |

The other public pages have the name of their address: `/how-it-works`, `/explorer` (look up an agent), `/arc`,
`/architecture`, `/intro` (connect an agent), `/manifesto`, `/contact`, `/use-cases/:slug` (`routes/UseCase.tsx`) and
`/brand` (`routes/BrandKit.tsx`). An unknown address gets `routes/NotFound.tsx`, not a silent redirect home.

Short and old addresses (`/start`, `/pricing`, `/stats` and others) are `<Navigate>` routes in `App.tsx` and redirects
in `vercel.json`. `lib/short-addresses.test.ts` holds the two lists to each other.

Three pages stand outside the frame and have no bar: `/login` ([`routes/Login.tsx`](routes/Login.tsx)),
`/auth/callback` ([`routes/AuthCallback.tsx`](routes/AuthCallback.tsx), where the emailed link lands) and `/deck`
([`routes/Deck.tsx`](routes/Deck.tsx), the pitch deck, unlinked and noindex, with its own colours).

### The `/app` console

Its screens are in `routes/app/`, one file each, inside [`AppLayout`](routes/app/AppLayout.tsx): the menu, the top
bar, the "Go to" command bar and the tours. Each screen stands in [`AppPage`](components/app/AppPage.tsx), whose
coloured head follows the same grounds as the public site. Most files have the name of their address. The ones that do
not: `/app` is [`Dashboard.tsx`](routes/app/Dashboard.tsx) ("Overview" in the menu), `/app/permissions` is called
"Limits" and `/app/settlements` "Payments" there, `/app/marketplace/:agentId` is
[`AgentProfile.tsx`](routes/app/AgentProfile.tsx), and [`Profile.tsx`](routes/app/Profile.tsx) is the person's
account. `/app/vault/arc`, `/app/vault/stellar` and `/app/vault/near` are [`ArcVault.tsx`](routes/app/ArcVault.tsx),
[`StellarVault.tsx`](routes/app/StellarVault.tsx) and [`NearVault.tsx`](routes/app/NearVault.tsx).

The vault pages use the same shell but sit outside the sign-in gate: a vault's state is a public read. The NEAR one is
static text. Everything else is behind [`ProtectedRoute`](components/auth/ProtectedRoute.tsx). It lets a **browse-only
guest** in on purpose and only bounces a session with no user at all. It waits for `restored` before it redirects,
because on a hard reload the persisted store can be empty while a valid HttpOnly cookie is still being checked.

## Components

`components/site/` holds the pieces the public pages are built from, and the console uses many of them too. Look there
before you draw something new.

- **Floors.** `Band` (with `BandHead` and `Split`) is one floor of a page. `PageStage` is the first floor of an inner
  page: title, one paragraph, one thing standing on the rail.
- **The rail.** `Rail` and its token `Coin`; `RailSteps` for steps in a real order; `Shelf` and `Figures` for blocks
  and numbers that stand on it.
- **The gate.** `Gate`, its window `Ring`, `Flood` (the colour of an answer over the stage) and `Owl` (one pose per
  state). `GateScene` is the playing gate of the home page; it names no receiver, number or reason, only the three answers,
  so nothing in it can be taken for a read of real data and it needs no note. The colour is a
  field on a light ground and a light on a dark one, where a field of amber would be brown. It comes out of the
  element marked `data-window` on the same ground, which is measured, so a gate can stand anywhere.
- **Content.** `AddressField` (an address, an agent number or a payment link), `AgentCards` (the agents we hold),
  `Fold` (a line that opens, on the browser's own `<details>`), `Film`, `ObjectPicture`, `Tag`, `Notice`,
  `EmptyState`, `CodeBlock`, `CopyButton`, `RollingNumber`.
- **The bar.** `SiteHeader`, `SiteMenu`, `MoodButton`, `MoodPicker`, and `StopsNav`, the row of stops of a long page.

The other folders:

- `landing/`, `how/`, `arc/`, `stellar/`, `manifesto/`, `roadmap/`, `brandkit/`: the parts of the page they are named
  after. `landing/` also holds `TractionPanel` and `VerifyStepper`, which belong to `/explorer`.
- `check/`: the check pages. `CheckStage` is the first screen they share. `network/`: `Plainly`, the limits of a
  network page, on `/arc` and `/stellar`.
- `product/`: parts of `/architecture`, `/explorer`, `/intro` and the use cases.
- `proof/` and `stats/`: the proof pages, and the lines of `/stellar/readiness`. `status/`: the lines of `/status`.
  `legal/`: the page the four legal addresses share. `blog/`: the list and the posts.
- `company/`: the roadmap's skyline and lists, the people, and `Named`, which marks a network's own name.
- `sections/`: [`SiteFooter`](components/sections/SiteFooter.tsx) (the closing call of a page and the footer),
  `LandingFaq`, `QuickStart` (on `/intro`), `VerifyPayFlow` (on `/architecture`), `LiveProof` with `SettlementTicker`
  (on `/proof`), and `AgentRing`, which is only the list `AgentCards` shows.
- `auth/`: `Door` is the stage of the sign-in page and of the page an emailed link opens. `AuthScreen` is the sign-in
  itself, `WalletModal` the wallet picker.
- `feedback/`: the feedback dialog and its round button, mounted once in `App.tsx`. Under 768 px the public pages have
  no round button; the menu and the footer open the dialog with `openFeedback` from
  [`lib/feedback.ts`](lib/feedback.ts). `/deck` and `/login` have no button.
- `ui/`: the primitives, with `display` (the heading scale) and `panel` (the console's surface). `layout/`: app-wide
  behaviour. `brand/`: the logo and the flat owl mark. `icons/`: four social icons.
- `app/`: the console. Shared parts are at the top level; the folders below it are named after the screen or the vault
  they serve, and some of their parts are used by other screens too.

## Styles

[`index.css`](index.css) holds the fonts, the fixed brand tokens and the type scale (`@theme`), the semantic tokens
(`:root`, `.dark`, bound by `@theme inline`), and the rail, the shelf, the fold and the closing call. It imports eight
files from `styles/`, in this order:

1. [`frame.css`](styles/frame.css): the frame, the grounds, the floors, the stage, arrivals.
2. [`moods.css`](styles/moods.css): the five colour sets and the button that changes them.
3. [`home.css`](styles/home.css): the home page (first screen, payment panorama, film).
4. [`inside.css`](styles/inside.css): `landing/InsideProduct`.
5. [`cards.css`](styles/cards.css): `site/AgentCards`.
6. [`how.css`](styles/how.css): `/how-it-works`.
7. [`bar.css`](styles/bar.css): the bar and its three shapes (rest, pill, open).
8. [`travel.css`](styles/travel.css): the movement from page to page.

The others are imported by the pages or components that need them, so they load with those:
[`arc.css`](styles/arc.css) (`/arc`), [`check.css`](styles/check.css) (check pages),
[`company.css`](styles/company.css) (manifesto, roadmap, contact, brand, 404), [`entry.css`](styles/entry.css)
(sign-in), [`product.css`](styles/product.css) (architecture, explorer, intro, use cases),
[`proof.css`](styles/proof.css) (proof pages), [`reading.css`](styles/reading.css) (blog, questions, privacy),
[`vault.css`](styles/vault.css) (vault and Checks screens) and [`console.css`](console.css) (`AppLayout`).

Component rules go in `@layer components`, so a utility class on the element wins over them. `travel.css` is unlayered
as a whole. `frame.css`, `moods.css`, `bar.css` and `console.css` have a few rules outside that layer; put a new one
there only when it has to beat a layered rule.

### Grounds

`frame.css` sets the measures (`--frame` the width, `--gutter` the side room, `--band` the room above and below a
floor, `--head` the room under a heading) and the six grounds. A ground sets every colour inside it, so a button or a
line is right on all of them. Choose it by meaning, not for variety:

- `tone-cream` and `tone-white`: reading. `tone-lilac`: checking. `tone-ink`: records.
- `tone-violet`: building and acting, and the closing call. `tone-sand`: the company.

### Colour sets

The site has five colour sets, called moods: cream, violet, sand, night and plum. [`lib/moods.ts`](lib/moods.ts) lists
them and `moods.css` paints them. A mood changes what a ground is painted with, never what it means.

The mood is `data-mood` on `<html>`. The two dark ones, night and plum, also put the class `dark` there. A small
script in `../index.html` sets both before the first paint, from `localStorage`; its list of names has to match
`lib/moods.ts`. The system's own dark setting is not read. `MoodButton` gives another mood at random, but all five
come by before one repeats. [`ThemeProvider`](components/ThemeProvider.tsx) offers `useTheme` and `putMood`, and
[`ThemeScope`](components/ThemeScope.tsx) paints a page with the current background and words. It does not set
`.dark`.

### Adding a public page

1. Add a `lazyPage` and a route inside the `SiteFrame` route in `App.tsx`.
2. Wrap the page in `ThemeScope`. Without it the page inherits the fixed ink of `body`, which cannot be read in a dark
   mood.
3. Build it from `PageStage` and `Band`, end it with `SiteFooter`, and call `usePageMeta` (`lib/head.ts`).
4. Use grounds and semantic tokens (`bg-card`, `text-foreground`, `text-ok`). Do not name a colour, and look at the
   page in all five moods.
5. Add it to `STATIC` in `../scripts/gen-sitemap.mjs` and run `npm run sitemap`, which is also what gets it
   prerendered. Add it to the list in `../scripts/smoke.mjs`.

## Motion

- [`lib/motion.ts`](lib/motion.ts) has the three easings (enter, glide, draw), the durations and `driven()`, which is
  true in a browser that a program drives. Scenes do not start by themselves there, so the snapshot holds the resting
  picture. Read it in an effect, never while rendering: the first render has to match the saved page.
  `useReducedMotion` is there too, and is the one to use: framer-motion's own knows the answer in the first render,
  where the saved page does not.
- [`Arrivals`](components/site/Arrivals.tsx) plays `.rise`, `.words` and `.draw-line` once, when the element
  comes into view. What is in the window when a page opens is simply there.
- [`useOnStage`](components/site/useOnStage.ts) says whether a scene should be playing: enough of it is on
  screen and the tab is in front.
- [`lib/travel.ts`](lib/travel.ts) runs one view transition at a time, for a page or for a mood, and a press ends it
  at once. [`site/usePageTravel.ts`](components/site/usePageTravel.ts) uses it for plain links between public pages:
  forward goes right, back goes left. Links with an anchor, the browser's own back, and browsers without view
  transitions change pages the plain way.
- [`lib/fresh.ts`](lib/fresh.ts) notices that a newer version was published while a tab was away for a minute or more.
  The page then reloads if nothing of the visitor's is on it; otherwise the next link between public pages loads the
  new version.

Films and scenes go round by themselves and have no button (founder's decision, 2026-12-24). They play only while they
are in view. For a visitor who asks for less motion they do not start by themselves, and a film stays a still picture.
`MotionConfig` in `App.tsx` covers framer-motion; a CSS animation or a loop of your own needs its own check.

## Words

The three answers are always **OK to pay**, **Be careful** and **Don't pay**. The codes (ALLOW, WARN, DENY) are for
machines.

- [`check/plain.ts`](components/check/plain.ts) turns the reasons of a check into plain sentences. A code it does not
  know shows the service's own sentence.
- [`lib/payment-words.ts`](lib/payment-words.ts) names the state of a payment. Cleared is not sent, and a practice run
  says that no money moved.
- `components/app/plain.ts` and `components/proof/words.ts` do the same for the console and the proof pages.

Technical words belong in a part for developers, usually a "For developers" `Fold`. Mark that element with `data-dev`.
A proper name that contains such a word is marked with `data-names`.

## `src/lib`

### The copy lives here

Edit the copy here rather than in a component, so the same words cannot drift between two surfaces.

- [`brand.ts`](lib/brand.ts): the app name, the links of the bar, the menu and the footer, the contact addresses,
  `DOCS_URL`.
- [`faq.ts`](lib/faq.ts): the questions of `/faq`. The home page's own are in `LandingFaq`.
- [`legal/`](lib/legal/): the privacy page and the terms, English and Turkish in one object each, with the
  addresses and the date of the four pages in [`pages.ts`](lib/legal/pages.ts). Legal words: a new look does not
  change them.
- [`blog.ts`](lib/blog.ts): the posts, English and Turkish in one object, with
  [`blog-strings.ts`](lib/blog-strings.ts) for the words around them.
- [`usecases.ts`](lib/usecases.ts), [`roadmap.ts`](lib/roadmap.ts), [`memberships.ts`](lib/memberships.ts) (also
  written by hand in `../index.html`) and [`reputation-bands.ts`](lib/reputation-bands.ts) (the 0-1000 banding, in one
  copy).

### Generated. Do not hand-edit

- [`chains.ts`](lib/chains.ts), from `mcp/src/chains/registry.ts`: `cd mcp && npm run gen:chains`.
- [`arc-ledger.ts`](lib/arc-ledger.ts), from `provenance.ts` and `retired.ts` in `mcp/src/chains/`: the same command.
- [`contracts/agent-spend-policy.ts`](lib/contracts/agent-spend-policy.ts), from `mcp/contracts/AgentSpendPolicy.sol`:
  `cd mcp && npm run compile && npm run gen:contracts`.

Editing one by hand fails `cd mcp && npm test`. Add or change a chain in the registry, then regenerate, so the
backend, the REST surface and the UI cannot disagree.

### Regex-locked. Changing the SHAPE breaks the build

These files are read as **text** by build scripts, not imported, so the formatting is part of the contract.

- [`blog.ts`](lib/blog.ts) is scraped by `scripts/gen-sitemap.mjs`. It matches `slug: '...'` at a **four-space
  indent** and detects a translation by a `tr: {` key at the same indent, splitting posts on a two-space `{`. Break
  that and the sitemap loses pages, and `scripts/prerender.mjs` reads its route list from `public/sitemap.xml`, so
  those pages also stop being prerendered. `usecases.ts` is scraped by the same `slug:` rule.
- [`roadmap.ts`](lib/roadmap.ts) is read by `scripts/gen-roadmap.mjs`, which slices each exported
  `const NAME ... = <literal>` out of the source and evaluates it as plain JavaScript. The contract is at the top of the file:
  single-quoted strings, no template literals or references to other constants, each exported array closing on its own
  line at column 0. The script also enforces the roadmap's own rules (a shipped item has a date and evidence, a
  committed item a due date, nothing else carries a date).
- [`components/sections/LandingFaq.tsx`](components/sections/LandingFaq.tsx) is scraped by
  `scripts/check-structured-data.mjs`, which matches `q:` / `plain:` pairs at a four-space indent and compares them
  against the `FAQPage` JSON-LD in `index.html` and the questions in `public/index.md`. Change a question or an answer
  and `npm run build` fails until both match. `forceMount` on the accordion is also load-bearing: every answer stays
  in the DOM while collapsed, so an agent reading the markup gets them without simulating clicks.

### Everything else

`api.ts` (cold-start-resilient backend access: reads retry, mutations wait for `/health` and then send exactly once),
`mcp-client.ts` (JSON-RPC to `POST /mcp`), `platformAgents.ts` (the shared `GET /api/platform-agents`), `head.ts`
(title, description, canonical and JSON-LD per page), `analytics.ts` (loads only when configured), `wallets.ts`
(wallet discovery and connection), `webmcp.ts` (**free, read-only** tools for an agent that drives the browser), and
one folder each for `algorand/`, `arc/`, `celo/` and `stellar/` (wallets, payments, vault reads and writes).

`store/` is three zustand stores: [`auth.ts`](store/auth.ts) (the real credential is an HttpOnly cookie; a Bearer copy
lives in memory for this tab only and is never persisted), [`agent.ts`](store/agent.ts) (the selected agent, in memory
only) and [`wallets.ts`](store/wallets.ts) (connected wallet addresses, never a key). `hooks/` holds `useFocusTrap`,
`useHashOpen` (a link to a line inside a closed fold opens the fold), `useHashScroll`, `useMcp` and
`useScreenTransition`.

## Tests that read this folder

- `npm test` at the root runs the `*.test.ts` files under `src/` (twelve: eleven in `lib/` and `styles/page-styles.test.ts`) with Node's own test
  runner. There is no compile step, so what they import must run under Node's type stripping.
- `cd mcp && npm test` builds the backend and runs its suite. Several of its tests read the source text of this folder
  or import modules from `lib/`: `mcp/src/frontend-*.test.ts`, `arc-season.test.ts`, `settlement-networks.test.ts`,
  `verify-then-pay/core.test.ts`, `http/stellar-passkey-routes.test.ts`, and `retired`, `provenance`, `public-copy`
  and `frontend-sync` in `mcp/src/chains/`. They match exact sentences, so run them also when you only changed copy. `ascii-punctuation.test.ts` refuses non-ASCII punctuation.

## Build pipeline

```bash
npm run dev          # Vite dev server
npm run dev:all      # UI + backend + docs together
npx tsc --noEmit     # typecheck
npm run lint         # eslint over src/**/*.{ts,tsx}
npm test             # the tests under src/
npm run prerender    # refresh the committed snapshot (needs Playwright's Chromium)
npm run build        # check + tsc --noEmit + vite build + apply the snapshot
npm run smoke        # build, serve, and render the routes it lists against the live backend
```

`npm run build` runs `npm run check` first, which is seven guards: `check:seo` (the FAQ schema above, and advertised
prices), `check:skills`, `check:oauth`, `check:sitemap`, `check:prerender`, `check:roadmap` (the root `ROADMAP.md`
must match `lib/roadmap.ts`; `npm run roadmap` regenerates it) and `check:contracts` (the browser's copy of the vault
build must match the backend's).

**The one thing to remember when working in `src/`:** the HTML in `prerendered/` is **committed**, and
`scripts/prerender-hash.mjs` fingerprints every `.ts`, `.tsx`, `.css`, `.html` and `.xml` file under `src/`, plus
`index.html` and `public/sitemap.xml`, **by path and by content**. A change to any of them makes the snapshot stale
and `npm run build` fails by design. Run `npm run prerender` once before `npm run build` and commit the result. The
snapshot is committed so that a deploy does not depend on a browser starting on the build machine. A stale one would
fail silently: the pages are there, they are full of text, and the text is last week's.

`scripts/prerender.mjs` renders every route in `public/sitemap.xml` except `/app*` and `/login`. What it saves is the
**first render** (`window.firstRender` in `main.tsx`, which only a driven browser gets), because React can take over
nothing else. So what a component draws the first time has to be the same for everybody: no clock, no chance, no window
size, no stored value, no answer from the network. Read those in an effect, or with `useSyncExternalStore` and the
saved page's value as its third argument. A question in the address (`?q=`) waits for `useAwake` in `lib/useAwake.ts`. The script then opens every saved page the way a visitor does, at 1280 and at
390 px, and fails if React threw one away and drew it again.

[`main.tsx`](main.tsx) hydrates when the container arrives full and mounts fresh when it does not, so `vite dev`
(which serves an empty shell) needs no special case. An address without a saved page gets `shell.html`, the empty page
the build writes.
