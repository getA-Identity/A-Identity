import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CircleAlert } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import PageStage from '../components/site/PageStage'
import { LivingOwl } from '../components/site/LivingOwl'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../components/site/Owl'
import { Coin, Rail } from '../components/site/Rail'
import { RingPictures } from '../components/site/Ring'
import { Button } from '../components/ui/button'
import { DisplayHeading } from '../components/ui/display'
import { Input } from '../components/ui/input'
import { CONTACT, DOCS_URL, MEETING_URL } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'
import ThemeScope from '../components/ThemeScope'
import {
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  feedbackMailto,
  submitFeedback,
  type FeedbackDraft,
} from '../lib/feedback'
import '../styles/entry.css'

/**
 * The server allows 2000 characters for the whole message, and the name and the topic lead it.
 * The box takes 1800, so a name this long always fits. The address limit is the server's own.
 */
const NAME_MAX = 120
const EMAIL_MAX = 254

// The first topic is the one the home page's button promises, so the form opens on it.
const TOPICS = ['Check my payees', 'Developers', 'Partnerships', 'Press', 'Feedback', 'Something else'] as const
type Topic = (typeof TOPICS)[number]

/** What each topic asks for, and the quicker way for someone who does not need to write at all. */
const ABOUT: Record<Topic, { ask: string; note: string; quick?: { before: string; label: string; to?: string; href?: string } }> = {
  'Check my payees': {
    ask: 'Which addresses or services does your agent pay, and on which network?',
    note: 'Send us the list and we look at who gets the money.',
    quick: { before: 'Only one address?', label: 'Check it yourself', to: '/check' },
  },
  Developers: {
    ask: 'How can we help?',
    note: 'Integration questions, SDK or MCP help, agent onboarding.',
    quick: { before: 'It may be written down already.', label: 'Read the docs', href: DOCS_URL },
  },
  Partnerships: {
    ask: 'How can we help?',
    note: 'Wallets, chains, and platforms that want to support Know Your Agent.',
    quick: { before: 'Or by email:', label: CONTACT.hello, href: `mailto:${CONTACT.hello}` },
  },
  Press: {
    ask: 'How can we help?',
    note: 'Story requests and brand assets.',
    quick: { before: 'Looking for the logo?', label: 'Open the brand page', to: '/brand' },
  },
  Feedback: { ask: 'What happened, or what would help?', note: 'What works, what does not, what is missing.' },
  'Something else': { ask: 'How can we help?', note: 'Anything that fits nowhere above.' },
}

/** The people behind the inboxes, for someone who would rather write to one of them. */
const PEOPLE = [
  { label: 'Aybars Dorman, CEO', address: CONTACT.ceo },
  { label: 'Meriç Cintosun, CTO', address: 'meric@a-identity.xyz' },
  { label: 'Müge Ayşe Polat, Head of Brand and Strategy', address: 'muge@a-identity.xyz' },
]

const linkClass =
  'rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]'

type Phase =
  | { name: 'idle' }
  | { name: 'sending' }
  | { name: 'sent' }
  | { name: 'fallback'; reason: string }
  | { name: 'error'; reason: string }

/** A label above, the field, and under it either what is wrong or nothing. */
function Field({ id, label, error, children }: { id: string; label: ReactNode; error?: string | false; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[17px] font-medium leading-snug">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 flex items-start gap-2 text-[15px] font-medium leading-snug text-danger">
          <CircleAlert size={17} aria-hidden="true" className="mt-px shrink-0" />
          {error}
        </p>
      )}
    </div>
  )
}

const POSE: Record<Exclude<Phase['name'], 'idle'>, OwlPose> = { sending: 'down', sent: 'ok', fallback: 'resting', error: 'resting' }
const POSES: readonly OwlPose[] = ['down', 'ok', 'resting']

/** What became of the message, said in the place where it was sent from. */
export function Outcome({ phase, mailto, onAgain, headingRef }: { phase: Exclude<Phase, { name: 'idle' }>; mailto: string; onAgain: () => void; headingRef?: React.Ref<HTMLHeadingElement> }) {
  const big = phase.name === 'sent'
  return (
    <div className={cn('flex flex-col gap-5 sm:flex-row sm:items-end', big ? 'sm:gap-10' : 'sm:gap-7')}>
      <div className={cn('shrink-0 overflow-hidden pt-6', big ? 'w-[240px]' : 'w-[172px]')}>
        <OwlOnDisc className="mx-auto -mb-[3px] w-fit">
          <OwlSwitch pose={POSE[phase.name]} poses={POSES} width={big ? 200 : 140} />
        </OwlOnDisc>
        <Rail height={12} className="rounded-[3px]" />
      </div>
      <div className="max-w-[46ch] text-[17px] leading-relaxed text-foreground/80">
        {phase.name === 'sending' && <p role="status">Sending your message.</p>}
        {phase.name === 'sent' && (
          <div role="status">
            <DisplayHeading as="h2">
              <span ref={headingRef} tabIndex={-1} className="outline-none">
                Message sent.
              </span>
            </DisplayHeading>
            <p className="mt-3">It reached the team inbox. We reply to the email you gave.</p>
            <Button type="button" variant="secondary" onClick={onAgain} className="mt-6">
              Send another
            </Button>
          </div>
        )}
        {phase.name === 'fallback' && (
          <div role="alert">
            <p className="font-semibold text-foreground">Not sent: {phase.reason}</p>
            <p className="mt-1">
              Nothing you typed is lost.{' '}
              <a href={mailto} className={linkClass}>
                Send it by email instead
              </a>
              , with your message filled in.
            </p>
          </div>
        )}
        {phase.name === 'error' && (
          <div role="alert">
            <p className="font-semibold text-foreground">Not sent: {phase.reason}</p>
            <p className="mt-1">Your message is still in the form.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function Topics({ topic, onPick, disabled }: { topic: Topic; onPick: (t: Topic) => void; disabled: boolean }) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-9 sm:mb-11">
        <DisplayHeading as="h2">
          What is it about?
        </DisplayHeading>
      </legend>
      <ul className="shelf grid-cols-2 gap-x-3 gap-y-[40px] sm:grid-cols-3 lg:grid-cols-6 lg:gap-x-4">
        {TOPICS.map((t) => (
          <li key={t}>
            <label className="topic group flex h-[126px] cursor-pointer flex-col justify-between rounded-t-[26px] bg-card p-4 transition-colors duration-150 hover:bg-foreground/[0.1] has-[:checked]:bg-ink has-[:checked]:text-cream dark:has-[:checked]:bg-[#2c4259] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring sm:h-[158px] sm:p-5">
              <input type="radio" name="topic" value={t} checked={topic === t} onChange={() => onPick(t)} className="sr-only" />
              <span aria-hidden="true" className="topic-window -ml-1 -mt-1">
                <span className="absolute inset-[9%] overflow-hidden rounded-full group-has-[:checked]:bg-[#0f1a26]">
                  <span className="topic-token">
                    <Coin size={40} className="h-full w-full" />
                  </span>
                </span>
                <span className="topic-ring absolute inset-0">
                  <RingPictures tone="violet" tones={['violet']} sizes="52px" />
                </span>
              </span>
              <span className="text-[17px] sm:max-w-[9ch] sm:text-[19px] font-semibold leading-[1.12] tracking-[-0.018em]">{t}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  )
}

export default function Contact() {
  usePageMeta({
    title: 'Contact · A-Identity',
    description:
      'Reach the team behind A-Identity: integration and SDK questions, partnerships, press, feedback, or a call about putting an agent on-chain.',
    canonical: 'https://a-identity.xyz/contact',
  })

  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [topic, setTopic] = useState<Topic>('Check my payees')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  /** Set when Send was pressed and something was missing: from then on each field says what. */
  const [tried, setTried] = useState(false)
  const [emailOdd, setEmailOdd] = useState(false)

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

  // The browser's own checks count spaces and line breaks. These count what would be sent, and
  // each one is said next to its field.
  const wrong = {
    name: !name.trim() && 'Add your name.',
    email: !email.trim() ? 'Add your email, so we can reply.' : emailOdd && 'This does not look like an email address yet.',
    message: messageLength < FEEDBACK_MESSAGE_MIN && `Say a little more: at least ${FEEDBACK_MESSAGE_MIN} characters.`,
  }
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (sending) return
    const first = wrong.name ? nameRef : wrong.email ? emailRef : wrong.message ? messageRef : null
    if (first) {
      setTried(true)
      first.current?.focus()
      return
    }
    setTried(false)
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

  const about = ABOUT[topic]
  const flag = (id: string, error: string | false) => (tried && error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {})
  const bad = (error: string | false) => tried && error && 'border-danger hover:border-danger'

  // The ways that are not this form. The calendar is a link because a Google booking page does not
  // render inside an iframe.
  const others = (
    <div className="flex flex-col self-end">
      <h2 className="text-[clamp(1.5rem,1.3rem+0.8vw,2rem)] font-semibold leading-[1.1] tracking-[-0.024em]">Or skip the form.</h2>
      <dl className="mb-8 mt-3 divide-y divide-foreground/15">
        {PEOPLE.map((p) => (
          <div key={p.address} className="py-3.5 text-[17px] leading-snug">
            <dt className="text-foreground/80">{p.label}</dt>
            <dd className="mt-1">
              <a href={`mailto:${p.address}`} className={cn(linkClass, 'break-hash')}>
                {p.address}
              </a>
            </dd>
          </div>
        ))}
      </dl>
      <a
        href={MEETING_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-[300px] flex-col justify-between rounded-t-[32px] bg-ink p-8 text-cream transition-colors duration-150 hover:bg-[#213549] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-[#a884ff]"
      >
        <span>
          <span className="block text-[clamp(1.75rem,1.4rem+1.4vw,2.375rem)] font-semibold leading-[1.06] tracking-[-0.03em]">Book a call.</span>
          <span className="mt-3 block max-w-[26ch] text-[17px] leading-relaxed text-cream/85">Pick a time that suits you. The calendar is a Google page and opens in a new tab.</span>
        </span>
        <span className="inline-flex items-center gap-2 text-[17px] font-medium">
          Open the calendar <ArrowUpRight size={18} aria-hidden="true" />
        </span>
      </a>
    </div>
  )
  const columns = 'grid gap-x-20 gap-y-16 lg:grid-cols-[minmax(0,1fr)_380px]'

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="Talk to a human."
          lede={
            <>
              Write to us below, or send an email to{' '}
              <a href={`mailto:${CONTACT.agents}`} className={linkClass}>
                {CONTACT.agents}
              </a>
              .
            </>
          }
          prop={{ node: <LivingOwl className="w-[min(78vw,320px)] lg:w-[420px]" /> }}
        />

        <section aria-label="Write to us" className="relative overflow-x-clip px-5 pt-10 sm:px-8 sm:pt-14">
          <div className="mx-auto max-w-[1160px]">
            {phase.name === 'sent' ? (
              <div className={columns}>
                <div className="self-center">
                  <Outcome phase={phase} mailto="" onAgain={reset} headingRef={sentRef} />
                </div>
                {others}
              </div>
            ) : (
              <form onSubmit={onSubmit} noValidate>
                <Topics
                  topic={topic}
                  disabled={sending}
                  onPick={(t) => {
                    setTopic(t)
                    edited()
                  }}
                />

                <p className="mt-8 text-[17px] leading-relaxed text-foreground/80">
                  {about.note}
                  {about.quick && (
                    <>
                      {' '}
                      {about.quick.before}{' '}
                      {about.quick.to ? (
                        <Link to={about.quick.to} className={linkClass}>
                          {about.quick.label}
                        </Link>
                      ) : (
                        <a href={about.quick.href} {...(about.quick.href?.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={linkClass}>
                          {about.quick.label}
                        </a>
                      )}
                    </>
                  )}
                </p>

                <div className={cn(columns, 'mt-10 sm:mt-12')}>
                  <div className="flex max-w-[680px] flex-col gap-6 pb-4 lg:pb-14">
                    <div className="grid gap-6 sm:grid-cols-2 sm:gap-5">
                      <Field id="contact-name" label="Your name" error={tried && wrong.name}>
                        <Input
                          ref={nameRef}
                          id="contact-name"
                          autoComplete="name"
                          required
                          maxLength={NAME_MAX}
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value)
                            edited()
                          }}
                          disabled={sending}
                          className={cn(bad(wrong.name))}
                          {...flag('contact-name', wrong.name)}
                        />
                      </Field>
                      <Field id="contact-email" label="Your email" error={tried && wrong.email}>
                        <Input
                          ref={emailRef}
                          id="contact-email"
                          type="email"
                          autoComplete="email"
                          required
                          maxLength={EMAIL_MAX}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value)
                            setEmailOdd(e.target.validity.typeMismatch)
                            edited()
                          }}
                          disabled={sending}
                          className={cn(bad(wrong.email))}
                          {...flag('contact-email', wrong.email)}
                        />
                      </Field>
                    </div>
                    <Field id="contact-message" label={about.ask} error={tried && wrong.message}>
                      <textarea
                        ref={messageRef}
                        id="contact-message"
                        rows={6}
                        required
                        minLength={FEEDBACK_MESSAGE_MIN}
                        maxLength={FEEDBACK_MESSAGE_MAX - 200}
                        value={message}
                        onChange={(e) => {
                          setMessage(e.target.value)
                          edited()
                        }}
                        disabled={sending}
                        className={cn(
                          'block min-h-[168px] w-full resize-y rounded-2xl border border-foreground/20 bg-card px-4 py-3 text-[17px] leading-relaxed text-foreground transition-colors duration-150 hover:border-foreground/35 focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50',
                          bad(wrong.message),
                        )}
                        {...flag('contact-message', wrong.message)}
                      />
                    </Field>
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
                    <div>
                      <Button type="submit" size="lg" disabled={sending} aria-busy={sending} className="w-full sm:w-auto sm:min-w-[180px]">
                        {sending ? 'Sending' : 'Send message'}
                      </Button>
                    </div>
                    {phase.name !== 'idle' && <Outcome phase={phase} mailto={feedbackMailto(draft())} onAgain={reset} />}
                    <p className="max-w-[62ch] text-[15px] leading-relaxed text-foreground/70">
                      This goes to the team inbox, {CONTACT.hello}. With it we send the page, your browser details,
                      your account if you are signed in, and a hashed connection marker. Never your IP address.
                    </p>
                  </div>
                  {others}
                </div>
              </form>
            )}
          </div>
          <Rail height={20} className="-mx-5 w-auto sm:-mx-8" />
          <div className="mx-auto max-w-[1160px] pt-10">
            <p className="text-[17px] text-foreground/80">
              To look someone up yourself, the explorer is open to everyone.{' '}
              <Link to="/explorer" className={cn(linkClass, 'whitespace-nowrap')}>
                Look up an agent
              </Link>
            </p>
          </div>
        </section>

      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
