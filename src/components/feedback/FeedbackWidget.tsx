import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CircleAlert, CircleCheck, Loader2, Mail, MessageSquare, X } from 'lucide-react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { useTheme } from '../ThemeProvider'
import { cn } from '../../lib/utils'
import { DUR, EASE_ENTER } from '../../lib/motion'
import { CONTACT } from '../../lib/brand'
import { useCornerStack } from '../layout/useCornerStack'
import {
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  feedbackMailto,
  hidesFeedbackWidget,
  submitFeedback,
  type FeedbackDraft,
  type FeedbackKind,
} from '../../lib/feedback'

/**
 * The feedback button in the bottom-right corner of every page, and the dialog it opens.
 *
 * Mounted once in App, inside the router (it reads the location to place itself) and
 * outside the routes, so the console gets it too. The dark theme is a scoped class, not a
 * class on <html>, so this applies the scope to its own root from the same preference the
 * pages read; otherwise a dialog over the dark console would render permanently light.
 *
 * Status is honest end to end: "It reached our inbox" appears only when the server said
 * `delivered: true`, which it only says after the email provider accepted the message.
 * When the server cannot send (no key, the provider refused, or it ignored the request),
 * the dialog shows the reason and a mailto link with the message prefilled, so nothing typed is lost.
 */

type Phase =
  | { name: 'idle' }
  | { name: 'sending' }
  | { name: 'sent' }
  | { name: 'fallback'; reason: string }
  | { name: 'error'; reason: string }

const EMPTY: FeedbackDraft = { kind: 'idea', message: '', email: '', website: '' }

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

const fieldClass =
  'flex w-full rounded-2xl border border-foreground/20 bg-card px-4 py-3 text-base leading-relaxed text-foreground transition-colors duration-150 placeholder:text-foreground/60 hover:border-foreground/35 focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50'

export default function FeedbackWidget() {
  const { pathname } = useLocation()
  const { theme } = useTheme()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<FeedbackDraft>(EMPTY)
  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  // Set when Send was pressed on a note that is too short, so the length line turns into an error.
  const [tried, setTried] = useState(false)
  const uid = useId()

  const close = useCallback(() => {
    setOpen(false)
    // A delivered note is done and the draft is cleared. A fallback or an error goes back
    // to the form with the draft kept, so nothing typed is lost between opens. A send in
    // flight is left alone: it finishes and the next open shows what happened.
    if (phase.name === 'sent') {
      setDraft(EMPTY)
      setPhase({ name: 'idle' })
    } else if (phase.name === 'fallback' || phase.name === 'error') {
      setPhase({ name: 'idle' })
    }
  }, [phase.name])

  // The latest close for the Escape handler. Read through a ref so the effect below runs once
  // per open: depending on close itself re-ran it on every phase change, and each cleanup sent
  // focus to the opener behind the dialog.
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  }, [close])

  // Body scroll lock, Escape, and focus restored to the button that opened the dialog.
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    const t = window.setTimeout(() => firstFieldRef.current?.focus(), 30)
    const opener = triggerRef.current
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
      window.clearTimeout(t)
      opener?.focus()
    }
  }, [open])

  // React applies autoFocus only to form controls, not to a link, so the fallback's mailto
  // link is focused by hand.
  const mailtoRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (open && phase.name === 'fallback') mailtoRef.current?.focus()
  }, [open, phase.name])

  // A small trap: Tab and Shift+Tab cycle inside the panel while it is open.
  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panelRef.current) return
    const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (n) => n.offsetParent !== null || n === document.activeElement,
    )
    if (nodes.length === 0) return
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const messageLength = draft.message.trim().length
  const canSend = messageLength >= FEEDBACK_MESSAGE_MIN && messageLength <= FEEDBACK_MESSAGE_MAX

  const tooShort = messageLength < FEEDBACK_MESSAGE_MIN
  const showLength = tooShort && (tried || messageLength > 0)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (phase.name === 'sending') return
    // Never a greyed-out Send: a note that is too short gets the reason in red and the cursor.
    if (!canSend) {
      setTried(true)
      messageRef.current?.focus()
      return
    }
    setTried(false)
    setPhase({ name: 'sending' })
    const outcome = await submitFeedback(draft)
    if (outcome.kind === 'sent') setPhase({ name: 'sent' })
    else if (outcome.kind === 'fallback') setPhase({ name: 'fallback', reason: outcome.reason })
    else setPhase({ name: 'error', reason: outcome.reason })
  }

  // Leaving for a page without the button closes the dialog, so its scroll lock goes with it.
  const hidden = hidesFeedbackWidget(pathname)
  useEffect(() => {
    if (hidden) setOpen(false)
  }, [hidden])

  // Some parts of a page need their whole width; there the button steps aside. An open dialog
  // keeps it mounted, because the dialog hands focus back to it when it closes.
  const cornerShown = useCornerStack(pathname)
  const dark = theme === 'dark' ? 'dark' : ''
  const titleId = `${uid}-title`
  const noteId = `${uid}-note`

  if (hidden) return null

  return (
    <>
      {/* The trigger, bottom right on every page. It sits at z-30, under the z-40 scrims of the
          console drawer and the spotlight dialog, so an open overlay covers it; the dialog below
          is z-[70] so it covers them in turn. Hidden in print, because /deck?print=1 is the PDF
          source. */}
      {(cornerShown || open) && (
      <div className={cn(dark, 'print:hidden')}>
        <Button
          ref={triggerRef}
          type="button"
          variant="inverse"
          aria-label="Send feedback"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="group fixed right-6 z-30 h-11 min-w-11 gap-0 px-[13px] shadow-lg"
          style={{ bottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <MessageSquare size={18} className="shrink-0" aria-hidden="true" />
          {/* Only the round button at rest: with its word it reaches into the text beside it on a
              laptop. The word comes out under a pointer or the keyboard, and stays on a wide window. */}
          <span className="max-w-0 overflow-hidden text-sm opacity-0 transition-[max-width,padding,opacity] duration-200 ease-[var(--ease-enter)] group-hover:max-w-24 group-hover:pl-2 group-hover:opacity-100 group-focus-visible:max-w-24 group-focus-visible:pl-2 group-focus-visible:opacity-100 min-[1640px]:max-w-24 min-[1640px]:pl-2 min-[1640px]:opacity-100 motion-reduce:transition-none">
            Feedback
          </span>
        </Button>
      </div>
      )}

      <AnimatePresence>
        {open && (
          <div className={cn(dark, 'fixed inset-0 z-[70] flex items-center justify-center p-3 text-foreground sm:p-4')}>
            <motion.div
              className="absolute inset-0 bg-ink/50 dark:bg-black/60"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={close}
              aria-hidden="true"
            />
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={phase.name === 'sent' || phase.name === 'fallback' ? undefined : noteId}
              onKeyDown={onPanelKeyDown}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: DUR.base, ease: EASE_ENTER }}
              className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-[520px] overflow-y-auto rounded-[28px] bg-card p-6 text-foreground shadow-[0_32px_80px_-20px_rgba(15,26,38,0.55)] sm:max-h-[calc(100dvh-2rem)] sm:p-7"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id={titleId} className="text-[1.5rem] font-semibold sm:text-[1.75rem] leading-[1.1] tracking-[-0.026em]">
                    Tell us what you think
                  </h2>
                  <p className="mt-2 text-[17px] leading-snug text-foreground/75">A bug, an idea, a question. It goes to the team inbox.</p>
                </div>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="-mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X size={19} aria-hidden="true" />
                </button>
              </div>

              {phase.name === 'sent' ? (
                <div className="mt-6 flex flex-col items-start gap-4">
                  <div role="status" className="flex items-center gap-2.5 text-[17px] font-semibold text-ok">
                    <CircleCheck size={20} aria-hidden="true" />
                    Thanks. It reached our inbox.
                  </div>
                  <p className="text-[17px] leading-relaxed text-foreground/80">
                    {draft.email.trim() ? 'We will reply to the address you left.' : 'You did not leave an address, so we cannot reply, but we read every note.'}
                  </p>
                  <Button type="button" variant="inverse" onClick={close} autoFocus>
                    Close
                  </Button>
                </div>
              ) : phase.name === 'fallback' ? (
                <div className="mt-6 flex flex-col items-start gap-4">
                  <p role="alert" className="flex gap-2.5 text-[17px] font-semibold leading-snug text-warn">
                    <CircleAlert size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
                    Not sent. {phase.reason}
                  </p>
                  <p className="text-[17px] leading-relaxed text-foreground/80">
                    Your message is kept below. Send it by email instead, and it opens in your mail app with the text filled in.
                  </p>
                  <div className="w-full whitespace-pre-wrap rounded-[20px] bg-foreground/[0.06] px-4 py-3 text-base leading-relaxed [overflow-wrap:anywhere]">{draft.message.trim()}</div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild>
                      <a ref={mailtoRef} href={feedbackMailto(draft)}>
                        <Mail size={16} aria-hidden="true" />
                        Email {CONTACT.hello}
                      </a>
                    </Button>
                    <Button type="button" variant="outline" onClick={close}>
                      Close
                    </Button>
                  </div>
                </div>
              ) : (
                <form className="mt-6 flex flex-col gap-5" onSubmit={onSubmit} noValidate>
                  <fieldset className="min-w-0">
                    <legend className="mb-2.5 text-base font-medium">What kind of note is this?</legend>
                    <div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-4">
                      {FEEDBACK_KINDS.map((k) => (
                        <label
                          key={k.id}
                          className="flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-foreground/[0.07] px-2 text-[15px] font-medium transition-colors duration-150 hover:bg-foreground/[0.12] has-[:checked]:bg-foreground has-[:checked]:text-background has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-card"
                        >
                          <input
                            ref={k.id === draft.kind ? firstFieldRef : undefined}
                            type="radio"
                            name={`${uid}-kind`}
                            value={k.id}
                            checked={draft.kind === k.id}
                            onChange={() => setDraft((d) => ({ ...d, kind: k.id as FeedbackKind }))}
                            className="sr-only"
                          />
                          {k.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <div>
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                      <label htmlFor={`${uid}-message`} className="text-base font-medium">
                        What happened, or what would help?
                      </label>
                      <span
                        className={cn('text-sm tabular-nums', draft.message.length > FEEDBACK_MESSAGE_MAX ? 'text-danger' : 'text-foreground/70')}
                      >
                        {draft.message.length}/{FEEDBACK_MESSAGE_MAX}
                      </span>
                    </div>
                    <textarea
                      ref={messageRef}
                      id={`${uid}-message`}
                      required
                      minLength={FEEDBACK_MESSAGE_MIN}
                      maxLength={FEEDBACK_MESSAGE_MAX}
                      rows={4}
                      value={draft.message}
                      onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))}
                      placeholder="The more specific, the faster we can act on it."
                      aria-invalid={tried && tooShort ? true : undefined}
                      aria-describedby={showLength ? `${uid}-length` : undefined}
                      className={cn(fieldClass, 'min-h-[7rem] resize-y', tried && tooShort && 'border-danger hover:border-danger')}
                    />
                    {showLength && (
                      <p
                        id={`${uid}-length`}
                        role={tried ? 'alert' : undefined}
                        className={cn('mt-2 text-[15px]', tried ? 'font-medium text-danger' : 'text-foreground/70')}
                      >
                        At least {FEEDBACK_MESSAGE_MIN} characters, {FEEDBACK_MESSAGE_MIN - messageLength} to go.
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor={`${uid}-email`} className="mb-2 block text-base font-medium">
                      Email, if you want a reply <span className="font-normal text-foreground/70">(optional)</span>
                    </label>
                    <Input
                      id={`${uid}-email`}
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      maxLength={254}
                      value={draft.email}
                      onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
                      placeholder="you@example.com"
                    />
                  </div>

                  {/* The honeypot. Hidden from people and from the tab order; a form filler
                      that writes into every field trips it and the server quietly drops the
                      request. */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor={`${uid}-website`}>Website</label>
                    <input
                      id={`${uid}-website`}
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={draft.website}
                      onChange={(e) => setDraft((d) => ({ ...d, website: e.target.value }))}
                    />
                  </div>

                  <p id={noteId} className="text-sm leading-relaxed text-foreground/75">
                    Along with your note we send the page, your browser's user agent, your account if you are signed in, and a salted connection marker, never your IP address.
                  </p>

                  {phase.name === 'error' && (
                    <p className="flex gap-2.5 rounded-[20px] bg-danger/10 px-4 py-3 text-base leading-snug text-danger" role="alert">
                      <CircleAlert size={19} aria-hidden="true" className="mt-px shrink-0" />
                      {phase.reason}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={close} disabled={phase.name === 'sending'}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={phase.name === 'sending'} aria-busy={phase.name === 'sending'}>
                      {phase.name === 'sending' ? (
                        <>
                          <Loader2 size={17} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                          Sending
                        </>
                      ) : phase.name === 'error' ? (
                        'Retry'
                      ) : (
                        'Send'
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  )
}
