import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CalendarDays, CircleAlert } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import PageStage from '../components/site/PageStage'
import { Band, BandHead, Split, nth } from '../components/site/Band'
import OwlWindow from '../components/brandkit/OwlWindow'
import { PEOPLE } from '../components/company/people'
import { Face, Ringed } from '../components/company/Portraits'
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
import '../styles/company.css'

/**
 * The server allows 2000 characters for the whole message, and the name and the topic lead it.
 * The box takes 1800, so a name this long always fits. The address limit is the server's own.
 */
const NAME_MAX = 120
const EMAIL_MAX = 254

// A company starts at the first topic, so the form opens on it.
const TOPICS = ['Check who we pay', 'Integration', 'Partnerships', 'Press', 'Feedback', 'Something else'] as const
type Topic = (typeof TOPICS)[number]

/** What each topic asks for, and the quicker way for someone who does not need to write at all. */
const ABOUT: Record<Topic, { ask: string; note: string; /** What we need to know, as questions. */ points?: readonly string[]; quick?: { before: string; label: string; to?: string; href?: string } }> = {
  'Check who we pay': {
    ask: 'Tell us about it',
    note: 'Three things help us to understand you.',
    points: ['What does your product do?', 'Who do your agents pay today? Paste up to ten addresses, agent numbers or payment links.', 'What worries you about it?'],
    quick: { before: 'Only one address?', label: 'Check it yourself', to: '/check' },
  },
  Integration: {
    ask: 'Tell us about your product',
    note: 'Our check inside your product, or help with one that is already there.',
    points: ['What does your product do?', 'How do your agents pay today? Tell us the wallet and the network.', 'When would you like to start?'],
    quick: { before: 'A developer can start today.', label: 'Open the quickstart', href: `${DOCS_URL}/developers/quickstart` },
  },
  Partnerships: {
    ask: 'How can we help?',
    note: 'For wallets, networks and platforms that want to work with us.',
    quick: { before: 'Or by email:', label: CONTACT.hello, href: `mailto:${CONTACT.hello}` },
  },
  Press: {
    ask: 'How can we help?',
    note: 'Questions for a story, and pictures you can use.',
    quick: { before: 'Looking for the logo?', label: 'Open the brand page', to: '/brand' },
  },
  Feedback: { ask: 'What happened, or what would help?', note: 'What works, what does not, what is missing.' },
  'Something else': { ask: 'How can we help?', note: 'Anything that fits nowhere above.' },
}

/**
 * One tile of "Or skip the form.": a face, or the calendar, in the brand's ring, and the words. The
 * six are equal blocks, each one a link as a whole. On a phone the ring stands beside the words,
 * smaller under 380 px so that an address keeps one line at 360, and from 640 px it stands over
 * them, where the last line keeps the foot of the tile. `write-to` is the name styles/company.css
 * draws the ring by as the tile arrives.
 */
const tile =
  'write-to rise block-hit group grid h-full grid-cols-[88px_minmax(0,1fr)] items-center gap-x-[18px] rounded-panel p-5 max-[380px]:grid-cols-[72px_minmax(0,1fr)] max-[380px]:gap-x-4 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring sm:flex sm:min-h-[300px] sm:flex-col sm:items-stretch sm:gap-6 sm:p-8'
/** How wide the ring stands from 640 px. Under it the first column of the tile says so. */
const ringWidth = 'sm:w-[116px]'
const tileWords = 'flex min-w-0 flex-col sm:grow'
const tileFoot = 'mt-3 sm:mt-auto sm:pt-6'
/**
 * Where the calendar stands among the six tiles from 1024 px: fifth, which is the middle of the
 * lower row when they are three over three. The four people before it and the one after it are
 * written in that order too. Under 1024 px it stands last (BookACall).
 */
const CALL_AT = 4

/**
 * The calendar tile. A link, because a Google booking page does not render inside an iframe. The
 * row writes it twice and one copy is always hidden: fifth from 1024 px, last under that. So a
 * keyboard and a screen reader meet the tiles in the order they are seen at every width, which
 * moving one copy with `order` did not give. The copy that appears when a window crosses 1024 px
 * is simply there: it does not replay its arrival. The ring a keyboard draws round the tile takes
 * the tile's own light colour: the lilac of a dark ground is too faint on the violet band it
 * stands on. The arrow keeps to the last word, so on a phone too narrow for one line (under
 * 349 px) the words break as "Open the" and "calendar", with the arrow beside it.
 */
function BookACall({ at, className }: { at: number; className: string }) {
  return (
    <li className={className}>
      <a href={MEETING_URL} target="_blank" rel="noopener noreferrer" style={nth(at)} className={cn(tile, 'tone tone-ink focus-visible:ring-foreground')}>
        <Ringed className={ringWidth} disc="grid place-items-center bg-foreground/10 text-foreground">
          <CalendarDays aria-hidden="true" strokeWidth={1.5} className="size-[42%]" />
        </Ringed>
        <span className={tileWords}>
          <span className="block text-title font-semibold">Book a call.</span>
          <span className={cn(tileFoot, 'text-body font-medium')}>
            Open the{' '}
            <span className="whitespace-nowrap">
              calendar
              <ArrowUpRight size={18} aria-hidden="true" className="ml-2 inline-block align-middle transition-[translate] duration-200 group-hover:translate-x-1 motion-reduce:transition-none" />
            </span>
            <span className="sr-only"> (opens in a new tab)</span>
          </span>
        </span>
      </a>
    </li>
  )
}

/** One of us: the tile is one link, to that person's mail. */
function WriteTo({ person, at }: { person: (typeof PEOPLE)[number]; at: number }) {
  // An address that has to break on a very narrow tile breaks after the @, never inside our name.
  // The link carries its name itself, because a browser reads a space into the name at the break.
  const [who, where] = person.address.split('@')
  return (
    <li>
      <a href={`mailto:${person.address}`} aria-label={`${person.name}, ${person.role}, ${person.address}`} style={nth(at)} className={cn(tile, 'bg-card text-card-foreground')}>
        <Face picture={person.picture} sizes="(min-width: 640px) 116px, 88px" className={ringWidth} />
        <span className={tileWords}>
          <span className="block text-title font-semibold">{person.name}</span>
          <span className="mt-1 block text-body sm:mt-2">{person.role}</span>
          <span className={cn(tileFoot, 'text-body font-medium underline decoration-current/50 underline-offset-4 group-hover:decoration-current')}>
            <span className="whitespace-nowrap">{who}@</span>
            <wbr />
            <span className="whitespace-nowrap">{where}</span>
          </span>
        </span>
      </a>
    </li>
  )
}

const linkClass =
  'rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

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
      <label htmlFor={id} className="mb-2 block text-body font-medium">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 flex items-start gap-2 text-small font-medium text-danger">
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
        <Rail height={16} />
      </div>
      <div className="max-w-[46ch] text-body text-foreground/80">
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
      <legend className="band-head">
        <DisplayHeading as="h2">What is it about?</DisplayHeading>
      </legend>
      <ul className="shelf grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {TOPICS.map((t, i) => (
          <li key={t}>
            {/* The transparent outline is for high contrast mode, which paints it and drops the ring. */}
            <label
              className={cn(
                'topic rise block-hit flex h-[164px] cursor-pointer flex-col justify-between rounded-t-panel p-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-transparent has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background sm:h-[208px]',
                topic === t ? 'tone tone-violet' : 'bg-card text-card-foreground hover:bg-row',
              )}
              style={nth(i % 6)}
            >
              <input type="radio" name="topic" value={t} checked={topic === t} onChange={() => onPick(t)} className="sr-only" />
              <span aria-hidden="true" className="topic-window -ml-1 -mt-1">
                <span className={cn('absolute inset-[9%] overflow-hidden rounded-full', topic === t && 'gate-window')}>
                  <span className="topic-token">
                    <Coin size={52} className="h-full w-full" />
                  </span>
                </span>
                <span className="topic-ring absolute inset-0">
                  <RingPictures tone="violet" tones={['violet']} sizes="64px" />
                </span>
              </span>
              <span className="text-body font-semibold leading-tight sm:max-w-[9ch] sm:text-sub">{t}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  )
}

export default function Contact() {
  usePageMeta({
    title: 'Contact | A-Identity',
    description:
      'Tell us what your product does, who your agents pay today and what worries you. A person on the A-Identity team reads it and answers by email.',
    canonical: 'https://a-identity.xyz/contact',
  })

  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [topic, setTopic] = useState<Topic>('Check who we pay')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  /** Set when Send was pressed and something was missing: from then on each field says what. */
  const [tried, setTried] = useState(false)
  const [emailOdd, setEmailOdd] = useState(false)

  // /contact?topic=feedback opens the form on Feedback, and ?topic=integration on Integration.
  // Read after the first render, so that render stays identical to the prerendered snapshot,
  // which knows no query.
  const [params] = useSearchParams()
  const asked = params.get('topic')
  useEffect(() => {
    if (asked === 'feedback') setTopic('Feedback')
    if (asked === 'integration') setTopic('Integration')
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

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="lilac"
          title="Talk to a human."
          lede={
            <>
              Send us ten receivers your agents pay, and we go through our answers with you. Write below, or send an email to{' '}
              <a href={`mailto:${CONTACT.hello}`} className={linkClass}>
                {CONTACT.hello}
              </a>
              .
            </>
          }
          prop={{ node: <OwlWindow /> }}
        />

        {phase.name === 'sent' ? (
          <Band tone="white" label="Write to us">
            <Outcome phase={phase} mailto="" onAgain={reset} headingRef={sentRef} />
          </Band>
        ) : (
          <form onSubmit={onSubmit} noValidate aria-label="Write to us">
            <Band as="div" tone="cream" stand>
              <Topics
                topic={topic}
                disabled={sending}
                onPick={(t) => {
                  setTopic(t)
                  edited()
                }}
              />
            </Band>

            <Band as="div" tone="white">
              <Split
                title={topic}
                lede={about.note}
                aside={
                  <div className="grid max-w-[36ch] gap-6 text-body text-foreground/80">
                    {about.points && (
                      <ol className="grid gap-3 text-foreground">
                        {about.points.map((p, i) => (
                          <li key={p} className="flex items-start gap-3 font-medium">
                            <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-small tabular-nums">
                              {i + 1}
                            </span>
                            <span className="pt-0.5">{p}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    <p>
                      <span className="font-medium text-foreground">What happens next: </span>
                      a person on our team reads it and answers to the email you give.
                    </p>
                    {about.quick && (
                      <p>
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
                      </p>
                    )}
                  </div>
                }
              >
                <div className="flex flex-col gap-6">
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
                        'block min-h-[188px] w-full resize-y rounded-card border border-foreground/20 bg-card px-4 py-3 text-base text-foreground transition-colors duration-150 hover:border-foreground/35 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50',
                        bad(wrong.message),
                      )}
                      {...flag('contact-message', wrong.message)}
                    />
                  </Field>
                  {/* The honeypot: hidden from people, so only a bot fills it. */}
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={(e) => setWebsite(e.target.value)} />
                  <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-start">
                    <Button type="submit" size="lg" disabled={sending} aria-busy={sending} className="w-full shrink-0 sm:w-auto sm:min-w-[180px]">
                      {sending ? 'Sending' : 'Send message'}
                    </Button>
                    <p className="max-w-[62ch] text-small text-foreground/75">
                      This goes to our team inbox, {CONTACT.hello}. We also send the page you wrote from, your browser details, your account if you are signed in, and a short code made from your connection, so we can see when many notes come from one place. The code is not your address.
                    </p>
                  </div>
                  {phase.name !== 'idle' && <Outcome phase={phase} mailto={feedbackMailto(draft())} onAgain={reset} />}
                </div>
              </Split>
            </Band>
          </form>
        )}

        <Band tone="violet">
          <BandHead title="Or skip the form." lede="Write to one of us, or pick a time and talk." />
          {/* Six tiles, the five of us and the calendar. From 1024 px they stand three over three with
              the calendar in the middle of the lower row. Under that they are two by two, or a list on
              a phone, and the calendar stands at the end, where it arrives one step after the last
              of us. */}
          <ul className="grid gap-[var(--gap)] sm:grid-cols-2 lg:grid-cols-3">
            {PEOPLE.slice(0, CALL_AT).map((p, i) => (
              <WriteTo key={p.address} person={p} at={i} />
            ))}
            <BookACall at={CALL_AT} className="max-lg:hidden" />
            {PEOPLE.slice(CALL_AT).map((p, i) => (
              <WriteTo key={p.address} person={p} at={CALL_AT + 1 + i} />
            ))}
            <BookACall at={PEOPLE.length + 1} className="lg:hidden" />
          </ul>
        </Band>

        {/* The token on the rail under this floor is 64 px high, 84 on a wide window: it rolls past
            below the words. */}
        <Band tone="cream" size="tight" className="pb-[76px] lg:pb-[100px]">
          <p className="text-lead text-foreground/80">
            Or look somebody up yourself.{' '}
            <Link to="/explorer" className={cn(linkClass, 'whitespace-nowrap')}>
              Look up an agent
            </Link>
          </p>
        </Band>
      </main>

      <SiteFooter owl={false} />
    </ThemeScope>
  )
}
