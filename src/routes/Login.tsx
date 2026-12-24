import AuthScreen from '../components/auth/AuthScreen'
import { usePageMeta } from '../lib/head'

export default function Login() {
  usePageMeta({
    title: 'Sign in | A-Identity',
    description: 'Sign in with your wallet or a link by email. Inside are your agents, the limits you set for them, and every check with its receipt.',
    canonical: 'https://a-identity.xyz/login',
  })
  return <AuthScreen />
}
