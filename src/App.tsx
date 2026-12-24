import { isValidElement, Suspense, useEffect } from 'react'
import { BrowserRouter, createRoutesFromElements, matchRoutes, Navigate, Route, Routes, type RouteObject } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import ScrollToTop from './components/layout/ScrollToTop'
import PageViews from './components/layout/PageViews'
import FeedbackWidget from './components/feedback/FeedbackWidget'
import Arrivals from './components/site/Arrivals'
import SiteFrame from './components/site/SiteFrame'
import { initAnalytics } from './lib/analytics'
import { lazyPage } from './lib/lazyPage'
import { registerWebMcpTools } from './lib/webmcp'
import { useAuth } from './store/auth'

// Landing stays in the entry chunk: it is the route almost everyone arrives on,
// and making it wait for a second round trip would trade a smaller bundle for a
// slower first paint on the only page that matters for that measurement.
import Landing from './routes/Landing'
import ProtectedRoute from './components/auth/ProtectedRoute'

/**
 * Everything else is split out. Before this, a visitor to the homepage
 * downloaded and parsed the entire authenticated console, the internal design
 * surfaces, the explorer and viem, in a single 1 MB chunk of which Lighthouse
 * measured 162 KB as unused on first paint.
 */
const Login = lazyPage(() => import('./routes/Login'))
const AuthCallback = lazyPage(() => import('./routes/AuthCallback'))
const HowItWorks = lazyPage(() => import('./routes/HowItWorks'))
const Manifesto = lazyPage(() => import('./routes/Manifesto'))
const Roadmap = lazyPage(() => import('./routes/Roadmap'))
const Intro = lazyPage(() => import('./routes/Intro'))
const Contact = lazyPage(() => import('./routes/Contact'))
const Faq = lazyPage(() => import('./routes/Faq'))
const Privacy = lazyPage(() => import('./routes/Privacy'))
const Terms = lazyPage(() => import('./routes/Terms'))
const Blog = lazyPage(() => import('./routes/Blog'))
const BlogPost = lazyPage(() => import('./routes/BlogPost'))
const UseCase = lazyPage(() => import('./routes/UseCase'))
const Explorer = lazyPage(() => import('./routes/Explorer'))
const CeloProof = lazyPage(() => import('./routes/CeloProof'))
const ChainProof = lazyPage(() => import('./routes/ChainProof'))
const Check = lazyPage(() => import('./routes/Check'))
const ChainCheck = lazyPage(() => import('./routes/ChainCheck'))
const CeloCheck = lazyPage(() => import('./routes/CeloCheck'))
const CeloPayment = lazyPage(() => import('./routes/CeloPayment'))
const Arc = lazyPage(() => import('./routes/Arc'))
const Stellar = lazyPage(() => import('./routes/Stellar'))
const StellarReadiness = lazyPage(() => import('./routes/StellarReadiness'))
const ProofIndex = lazyPage(() => import('./routes/ProofIndex'))
const Status = lazyPage(() => import('./routes/Status'))
const Architecture = lazyPage(() => import('./routes/Architecture'))
const BrandKit = lazyPage(() => import('./routes/BrandKit'))
const Deck = lazyPage(() => import('./routes/Deck'))
const NotFound = lazyPage(() => import('./routes/NotFound'))
const AppLayout = lazyPage(() => import('./routes/app/AppLayout'))
const Dashboard = lazyPage(() => import('./routes/app/Dashboard'))
const AgentId = lazyPage(() => import('./routes/app/AgentId'))
const Wallet = lazyPage(() => import('./routes/app/Wallet'))
const Settlements = lazyPage(() => import('./routes/app/Settlements'))
const Permissions = lazyPage(() => import('./routes/app/Permissions'))
const Marketplace = lazyPage(() => import('./routes/app/Marketplace'))
const AgentProfile = lazyPage(() => import('./routes/app/AgentProfile'))
// The account profile (the person), distinct from AgentProfile above (an agent).
const Profile = lazyPage(() => import('./routes/app/Profile'))
const Earnings = lazyPage(() => import('./routes/app/Earnings'))
const Checks = lazyPage(() => import('./routes/app/Checks'))
// Public console screen: the live Stellar vault panel. Its own chunk, and the only route
// that reaches Stellar Wallets Kit, which kit.ts loads with a dynamic import on first use.
const StellarVault = lazyPage(() => import('./routes/app/StellarVault'))
// Public console screen: the Arc vault panel, also its own chunk, carrying the vault's ABI and
// creation code (src/lib/contracts, generated) so no other route downloads them.
const ArcVault = lazyPage(() => import('./routes/app/ArcVault'))
// Public console screen: how the owner of a NEAR vault freezes it and withdraws from the
// command line. Static text, no wallet code.
const NearVault = lazyPage(() => import('./routes/app/NearVault'))

let pages: RouteObject[] | undefined
const pathTo = (pathname: string) => matchRoutes((pages ??= createRoutesFromElements(ROUTES)), pathname) ?? []
const fileOf = (element: unknown) => (isValidElement(element) ? (element.type as { load?: () => Promise<unknown> }).load : undefined)

/**
 * How to fetch the public page at an address, so that the frame can have it here before it moves
 * there. Null for the console, the sign-in, an address that only sends on and one that is not there.
 */
function pageAt(pathname: string) {
  const found = pathTo(pathname)
  const page = found.at(-1)?.route
  if (!page || page.path === '*' || !isValidElement(page.element) || page.element.type === Navigate) return null
  const frame = found[0].route.element
  if (!isValidElement(frame) || frame.type !== SiteFrame) return null
  return () => fileOf(page.element)?.() ?? Promise.resolve()
}

/** Every address of the site. Outside the component, so main.tsx can ask which page it is on. */
const ROUTES = (
  <>
    {/* Every public page stands in one frame, which holds the bar. */}
    <Route element={<SiteFrame pageAt={pageAt} />}>
      <Route path="/" element={<Landing />} />
      {/* Where a company reads how our answer goes into its own product. Every other page ends with a link to it. */}
      <Route path="/how-it-works" element={<HowItWorks />} />
      <Route path="/manifesto" element={<Manifesto />} />
      {/* The roadmap page and the GitHub ROADMAP.md render the same data (lib/roadmap.ts). */}
      <Route path="/roadmap" element={<Roadmap />} />
      <Route path="/intro" element={<Intro />} />
      {/* The brand kit is the brand page. There were two of them for a while: a thin
          press page on the public URL and the real kit hidden at /brand-kit, which is
          the wrong way round. One page, one indexable URL, and the old path redirects
          so anything already pointing at it still lands. */}
      <Route path="/brand" element={<BrandKit />} />
      <Route path="/brand-kit" element={<Navigate to="/brand" replace />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/faq" element={<Faq />} />
      <Route path="/privacy" element={<Privacy />} />
      {/* The terms are a page of their own, and both legal pages have a Turkish version under /tr,
          like the blog, so each has an address that can be linked and crawled. */}
      <Route path="/terms" element={<Terms />} />
      <Route path="/tr/privacy" element={<Privacy lang="tr" />} />
      <Route path="/tr/terms" element={<Terms lang="tr" />} />
      {/* Addresses people type by hand or still have from an older link, each one hop from the
          page that answers it. vercel.json redirects them as well, before the app loads, and
          lib/short-addresses.test.ts holds the two lists to each other. */}
      <Route path="/start" element={<Navigate to="/contact" replace />} />
      <Route path="/connect" element={<Navigate to="/contact" replace />} />
      <Route path="/feedback" element={<Navigate to="/contact?topic=feedback" replace />} />
      <Route path="/company" element={<Navigate to="/contact" replace />} />
      <Route path="/signup" element={<Navigate to="/login" replace />} />
      <Route path="/stats" element={<Navigate to="/proof" replace />} />
      <Route path="/algorand" element={<Navigate to="/check/algorand" replace />} />
      <Route path="/pricing" element={<Navigate to="/faq#what-does-it-cost" replace />} />
      <Route path="/blog" element={<Blog />} />
      <Route path="/blog/instant-finality-algorand-agents" element={<Navigate to="/blog/x402-on-algorand-gasless-agent-payments" replace />} />
      <Route path="/blog/:slug" element={<BlogPost />} />
      {/* Turkish lives under a locale prefix rather than a query string or a
          cookie, so each translation has its own crawlable, linkable URL. */}
      <Route path="/tr/blog" element={<Blog />} />
      <Route path="/tr/blog/:slug" element={<BlogPost />} />
      <Route path="/use-cases/idle-usdc-parked-in-usyc" element={<Navigate to="/check" replace />} />
      <Route path="/use-cases/:slug" element={<UseCase />} />
      <Route path="/explorer" element={<Explorer />} />
      <Route path="/celo-proof" element={<CeloProof />} />
      <Route path="/proof" element={<ProofIndex />} />
      <Route path="/proof/:rail" element={<ChainProof />} />
      {/* What answers right now, asked while the page is open. */}
      <Route path="/status" element={<Status />} />
      {/* Arc Mainnet: the featured network, live since the day it opened. */}
      <Route path="/arc" element={<Arc />} />
      {/* Before you pay: the per-chain check, on Arbitrum One until a chain is picked. ?q= runs it on load. */}
      <Route path="/check" element={<ChainCheck slug="arbitrum" frontDoor />} />
      <Route path="/check/robinhood" element={<ChainCheck slug="robinhood" />} />
      <Route path="/check/arbitrum" element={<ChainCheck slug="arbitrum" />} />
      {/* The paid check on Celo mainnet: the visitor's own EVM wallet signs one x402 payment. */}
      <Route path="/check/celo" element={<CeloCheck />} />
      {/* The Algorand check. It was /check once, so links of that kind arrive here from there. */}
      <Route path="/check/algorand" element={<Check />} />
      <Route path="/celo-payment" element={<CeloPayment />} />
      {/* Stellar: the passkey vault demo, run end to end on testnet by the visitor. */}
      <Route path="/stellar" element={<Stellar />} />
      {/* The Mainnet Readiness Checklist of the third Stellar sprint: static, from lib/stellar-readiness.ts. */}
      <Route path="/stellar/readiness" element={<StellarReadiness />} />
      <Route path="/architecture" element={<Architecture />} />
      {/* Was a silent redirect home, which made a dead link look like a working one. */}
      <Route path="*" element={<NotFound />} />
    </Route>
    <Route path="/login" element={<Login />} />
    <Route path="/auth/callback" element={<AuthCallback />} />
    {/* The pitch deck. Unlinked and noindex; /deck?print=1 is the PDF source. */}
    <Route path="/deck" element={<Deck />} />

    {/* The Stellar vault panel lives in the console shell but OUTSIDE the sign-in gate:
        a vault's state is a public read, and the page must work with no session and no
        wallet. Only its owner actions ask for a session, at the moment they need one. */}
    <Route path="/app/vault/stellar" element={<AppLayout />}>
      <Route index element={<StellarVault />} />
    </Route>
    {/* The Arc vault panel: public like the Stellar one. Reads come straight from the
        registry's Arc RPCs; every write is signed in the owner's own EVM wallet, and
        A-Identity signs nothing. It needs no session at any point. */}
    <Route path="/app/vault/arc" element={<AppLayout />}>
      <Route index element={<ArcVault />} />
    </Route>
    {/* The NEAR vault page: public like the other two, and static. It says how an
        owner freezes a vault and withdraws from it with the NEAR command line. */}
    <Route path="/app/vault/near" element={<AppLayout />}>
      <Route index element={<NearVault />} />
    </Route>

    <Route element={<ProtectedRoute />}>
      <Route path="/app" element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="checks" element={<Checks />} />
        <Route path="agent-id" element={<AgentId />} />
        <Route path="wallet" element={<Wallet />} />
        <Route path="settlements" element={<Settlements />} />
        <Route path="permissions" element={<Permissions />} />
        <Route path="marketplace" element={<Marketplace />} />
        <Route path="marketplace/:agentId" element={<AgentProfile />} />
        <Route path="earnings" element={<Earnings />} />
        <Route path="profile" element={<Profile />} />
      </Route>
    </Route>

  </>
)

export default function App() {
  // Restore the session from the HttpOnly cookie once on load (the token isn't in
  // localStorage anymore). A definitive 401 clears it; a cold backend leaves it intact.
  useEffect(() => {
    void useAuth.getState().restore()
  }, [])

  // Hand an agent driving this browser the same read tools a person gets from the
  // page, so it can ask "is this counterparty safe" directly instead of scraping.
  // No-op where the API is absent, which is most browsers today.
  useEffect(() => registerWebMcpTools(), [])

  // Nothing loads without a container id in the environment, which keeps local
  // development and preview deploys out of the numbers by construction.
  //
  // Deferred until the browser is idle. The tag is 167 KB and measuring a page
  // must not be a reason the page is slower to arrive; on a phone it was
  // competing for bandwidth with the fonts while the hero was still painting.
  // The first page view is recorded either way, because trackPageView runs off
  // the router and the timeout fires long before anyone can navigate.
  useEffect(() => {
    const start = () => initAnalytics()
    const id =
      window.requestIdleCallback?.(start, { timeout: 4000 }) ?? window.setTimeout(start, 1500)
    return () => {
      if (typeof id === 'number') window.clearTimeout(id)
      else window.cancelIdleCallback?.(id)
    }
  }, [])

  return (
    <BrowserRouter>
      <ScrollToTop />
      <PageViews />
      <Arrivals />
      {/* One switch honors prefers-reduced-motion for EVERY framer-driven animation
          (transforms and layout stop, opacity still fades), instead of each component
          opting in by hand. Bespoke rAF/interval loops still carry their own checks; the console's CSS
          animations are crushed by its own media rule in console.css. */}
      <MotionConfig reducedMotion="user">
      <Suspense fallback={null}>
      <Routes>{ROUTES}</Routes>
      </Suspense>
      {/* The feedback dialog of every page, and its button in the corner (under 768 px only in
          the console, a public page opens it from the menu and the footer there): inside the
          router so it can say which page a note came from, outside the routes so no page
          has to remember to mount it, and inside MotionConfig so its dialog honors
          prefers-reduced-motion like everything else. */}
      <FeedbackWidget />
      </MotionConfig>
    </BrowserRouter>
  )
}

/** Fetches the file of the page at this address, so that the first render can already show it. */
App.load = (pathname: string) => Promise.all(pathTo(pathname).map(({ route }) => fileOf(route.element)?.()))
