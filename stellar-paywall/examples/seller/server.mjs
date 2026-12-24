// A minimal seller: one paid route, configured by the environment.
//
// Every value below comes from the environment on purpose. If one is missing or wrong the
// paywall does not guess: GET /weather answers 503 with the list of problems, and the
// report is never served for free.
import express from 'express'
import { KIT_ID, payeeCheckHook, stellarPaywall } from '@a-identity/stellar-paywall'

const env = process.env
const port = Number(env.PORT || 4021)
const app = express()

app.use(
  stellarPaywall({
    network: env.STELLAR_NETWORK,
    payTo: env.PAY_TO,
    facilitator: env.FACILITATOR || 'openzeppelin-channels',
    facilitatorApiKey: env.FACILITATOR_API_KEY || undefined,
    rpcUrl: env.STELLAR_RPC_URL || undefined,
    routes: {
      'GET /weather': { priceUsd: env.PRICE_USD || '0.01', description: 'One weather report', mimeType: 'application/json' },
    },
    ...(env.TRUST_CHECK === 'on' ? { trust: { check: payeeCheckHook() } } : {}),
    // One line per sale. This is where a real seller writes to its own records.
    onReceipt: (receipt) => console.log(JSON.stringify({ sale: receipt })),
  }),
)

// The paid route. It runs after the payment is verified; its answer is held back until the
// payment is settled, so keep it free of side effects that cannot be repeated.
app.get('/weather', (_req, res) => {
  res.json({ city: 'Istanbul', temperatureC: 11, sky: 'clear', servedAt: new Date().toISOString() })
})

// A free route, to show that only the listed route is priced.
app.get('/', (_req, res) => {
  res.json({ service: 'stellar-paywall example seller', kit: KIT_ID, paid: ['GET /weather'], network: env.STELLAR_NETWORK ?? null })
})

app.listen(port, () => {
  console.log(`example seller on http://localhost:${port} (${KIT_ID}, ${env.STELLAR_NETWORK ?? 'network not set'})`)
})
