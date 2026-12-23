import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Bot, Check, Handshake, Loader2, Mail, Megaphone } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import SiteFooter from '../components/sections/SiteFooter'
import { CONTACT, DOCS_URL, EASE_OUT_EXPO, MEETING_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import ThemeScope from '../components/ThemeScope'
import {
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  feedbackMailto,
  submitFeedback,
  type FeedbackDraft,
} from '../lib/feedback'

/**
 * The server allows 2000 characters for the whole message, and the name and the topic lead it.
 * The box takes 1800, so a name this long always fits. The address limit is the server's own.
 */
const NAME_MAX = 120
const EMAIL_MAX = 254

const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: 0.6, ease: EASE_OUT_EXPO },
}

const CHANNELS = [
  {
    icon: Bot,
    title: 'Developers and agents',
    body: 'Integration questions, SDK or MCP help, agent onboarding.',
    action: { label: 'Read the docs', href: DOCS_URL, external: true },
  },
  {
    icon: Handshake,
    title: 'Partnerships',
    body: 'Wallets, chains, and platforms that want to support Know Your Agent.',
    action: { label: CONTACT.hello, href: `mailto:${CONTACT.hello}` },
  },
  {
    icon: Megaphone,
    title: 'Press',
    body: 'Story requests and brand assets.',
    action: { label: 'Brand kit', href: '/brand' },
  },
]

const TOPICS = ['Developers', 'Partnerships', 'Press', 'Feedback', 'Something else'] as const
type Topic = (typeof TOPICS)[number]

/** The people behind the inboxes, for someone who would rather write to one of them. */
const PEOPLE = [
  { label: 'Aybars Dorman, CEO', address: CONTACT.ceo },
  { label: 'Meriç Cintosun, CTO', address: 'meric@a-identity.xyz' },
  { label: 'Müge Ayşe Polat, Head of Brand and Strategy', address: 'muge@a-identity.xyz' },
]

const nextStepClass =
  'inline-flex items-center gap-2 rounded-full border border-foreground/15 px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/5'

export default function Contact() {
  usePageMeta({
    title: 'Contact · A-Identity',
    description:
      'Reach the team behind A-Identity: integration and SDK questions, partnerships, press, feedback, or a call about putting an agent on-chain.',
    canonical: 'https://a-identity.xyz/contact',
  })

  type Phase =
    | { name: 'idle' }
    | { name: 'sending' }
    | { name: 'sent' }
    | { name: 'fallback'; reason: string }
    | { name: 'error'; reason: string }

  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [topic, setTopic] = useState<Topic>('Developers')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')

  // /contact?topic=feedback opens the form on Feedback. Read after the first render, so that
  // render stays identical to the prerendered snapshot, which knows no query.
  const [params] = useSearchParams()
  const asked = params.get('topic')
  useEffect(() => {
    if (asked === 'feedback') setTopic('Feedback')
  }, [asked])

  // The same /api/feedback the corner button posts to, so the same honest
  // outcomes apply: "Message sent" only when the server says the email went out; otherwise the
  // reason and a prefilled mailto, so nothing typed is lost. The form has no name or topic field
  // on the server, so both lead the message.
  const draft = (): FeedbackDraft => ({
    kind: topic === 'Feedback' ? 'feedback' : 'inquiry',
    message: `Name: ${name.trim()}\nTopic: ${topic}\n\n${message.trim()}`,
    email,
    website,
  })
  const messageLength = message.trim().length
  const sending = phase.name === 'sending'

  // The form leaves the page when a message is sent, and the focus would be left on nothing.
  const sentRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (phase.name === 'sent') sentRef.current?.focus()
  }, [phase.name])

  // A refusal is about what was typed, so any edit takes it away.
  const edited = () => {
    if (phase.name === 'error') setPhase({ name: 'idle' })
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (sending) return
    // The browser's own checks count spaces and line breaks. These count what would be sent, and
    // say why nothing was, in the server's words.
    if (!name.trim()) {
      setPhase({ name: 'error', reason: 'Add your name.' })
      return
    }
    if (messageLength < FEEDBACK_MESSAGE_MIN) {
      setPhase({ name: 'error', reason: `Say a little more: at least ${FEEDBACK_MESSAGE_MIN} characters.` })
      return
    }
    setPhase({ name: 'sending' })
    const outcome = await submitFeedback(draft())
    if (outcome.kind === 'sent') setPhase({ name: 'sent' })
    else if (outcome.kind === 'fallback') setPhase({ name: 'fallback', reason: outcome.reason })
    // The server words its refusals for forms where the address is optional. Here it is not.
    else setPhase({ name: 'error', reason: outcome.reason.replace(' Leave it empty if you do not want a reply.', '') })
  }

  const reset = () => {
    setMessage('')
    setPhase({ name: 'idle' })
  }

  const input =
    'w-full rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-accent placeholder:text-foreground/40'

  return (
    <ThemeScope surface="background" className="w-full" style={{ fontFamily: 'var(--font-body)' }}>
      <PageHeader />

      <main className="mx-auto w-full max-w-[980px] px-5 py-16 sm:px-8 sm:py-24">
        <motion.span {...reveal} className="text-sm font-semibold tracking-wide text-accent">
          Contact
        </motion.span>
        <motion.h1
          {...reveal}
          className="mt-4 text-4xl font-bold leading-[1.1] tracking-tight text-foreground sm:text-5xl"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          Talk to a human.
        </motion.h1>
        <motion.p {...reveal} className="mt-6 max-w-2xl text-lg leading-relaxed text-foreground/65">
          Agents reach us through the protocol. People can use the form, or email{' '}
          <a href={`mailto:${CONTACT.agents}`} className="font-semibold text-accent hover:underline">
            {CONTACT.agents}
          </a>
          .
        </motion.p>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          {/* Form */}
          <motion.div {...reveal} className="rounded-3xl border border-border bg-card p-7 sm:p-8">
            {phase.name === 'sent' ? (
              <div className="flex flex-col items-center justify-center py-16 text-center" role="status">
                <div className="grid h-12 w-12 place-items-center rounded-full bg-ok/15 text-ok">
                  <Check size={24} aria-hidden="true" />
                </div>
                <h2 ref={sentRef} tabIndex={-1} className="mt-4 text-xl font-bold text-foreground outline-none">
                  Message sent.
                </h2>
                <p className="mt-2 max-w-sm text-sm text-foreground/55">
                  It reached the team inbox. We reply to the email you gave.
                </p>
                <button
                  type="button"
                  onClick={reset}
                  className="mt-5 rounded-full border border-foreground/15 px-5 py-2.5 text-sm font-semibold text-foreground/70 transition-colors hover:bg-foreground/5"
                >
                  Send another
                </button>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <input
                    className={input}
                    placeholder="Name"
                    aria-label="Name"
                    autoComplete="name"
                    required
                    maxLength={NAME_MAX}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value)
                      edited()
                    }}
                    disabled={sending}
                  />
                  <input
                    className={input}
                    type="email"
                    placeholder="Email"
                    aria-label="Email"
                    autoComplete="email"
                    required
                    maxLength={EMAIL_MAX}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      edited()
                    }}
                    disabled={sending}
                  />
                </div>
                <select
                  className={input}
                  aria-label="Topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value as Topic)}
                  disabled={sending}
                >
                  {TOPICS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <textarea
                  className={`${input} min-h-[140px] resize-y`}
                  placeholder="How can we help?"
                  aria-label="Message"
                  required
                  minLength={FEEDBACK_MESSAGE_MIN}
                  maxLength={FEEDBACK_MESSAGE_MAX - 200}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value)
                    edited()
                  }}
                  disabled={sending}
                />
                {/* The honeypot: hidden from people, so only a bot fills it. */}
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={sending}
                  className="mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white transition-transform hover:scale-[1.02] disabled:opacity-60 disabled:hover:scale-100"
                >
                  {sending ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Mail size={16} aria-hidden="true" />
                  )}
                  {sending ? 'Sending...' : 'Send message'}
                </button>
                {phase.name === 'fallback' && (
                  <p className="text-sm text-term-warn" role="alert">
                    Not sent: {phase.reason}{' '}
                    <a href={feedbackMailto(draft())} className="font-semibold underline">
                      Send it by email instead
                    </a>
                    , with your message filled in.
                  </p>
                )}
                {phase.name === 'error' && (
                  <p className="text-sm text-danger" role="alert">
                    Not sent: {phase.reason}
                  </p>
                )}
                <p className="text-xs leading-relaxed text-foreground/60">
                  This goes to the team inbox, {CONTACT.hello}. With it we send the page, your browser details,
                  your account if you are signed in, and a hashed connection marker. Never your IP address.
                </p>
              </form>
            )}
          </motion.div>

          {/* Channels */}
          <motion.div {...reveal} className="flex flex-col gap-4">
            {CHANNELS.map(({ icon: Icon, title, body, action }) => (
              <div key={title} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-center gap-2">
                  <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent/10 text-accent">
                    <Icon size={16} />
                  </div>
                  <h3 className="font-semibold text-foreground">{title}</h3>
                </div>
                <p className="mt-2 text-sm text-foreground/60">{body}</p>
                <a
                  href={action.href}
                  {...(action.href.startsWith('http')
                    ? { target: '_blank', rel: 'noopener noreferrer' }
                    : {})}
                  className="mt-3 inline-block text-sm font-semibold text-accent hover:underline"
                >
                  {action.label}
                </a>
              </div>
            ))}
          </motion.div>
        </div>

        {/* The two things to do here that are not writing to us. The calendar is a link because a
            Google booking page does not render inside an iframe. */}
        <motion.div {...reveal} className="mt-12">
          <h2 className="text-2xl font-bold tracking-tight text-foreground" style={{ fontFamily: 'var(--font-heading)' }}>
            Or just book a call.
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-foreground/55">
            Pick a time that suits you. To look someone up yourself, the explorer is open to everyone.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a href={MEETING_URL} target="_blank" rel="noopener noreferrer" className={nextStepClass}>
              Book a call <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <Link to="/explorer" className={nextStepClass}>
              Verify your agent or partner <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </motion.div>

        <motion.div {...reveal} className="mt-12 border-t border-border pt-8">
          <h2 className="text-sm font-semibold text-foreground">Write to a person</h2>
          <dl className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-3">
            {PEOPLE.map((p) => (
              <div key={p.address}>
                <dt className="text-sm text-foreground/60">{p.label}</dt>
                <dd className="mt-1">
                  <a href={`mailto:${p.address}`} className="break-all text-sm font-semibold text-accent hover:underline">
                    {p.address}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        </motion.div>
      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
