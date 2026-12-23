import { useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Film, type FilmName } from '../site/Film'
import { cn } from '../../lib/utils'

/*
 * The three films and the one moving picture.
 *
 * Each card says what the film shows, how long it is and where it differs from a perfect take:
 * these came out of video models, and somebody who puts one on a stage should know what they
 * will see.
 */
type Card = { name: FilmName; title: string; text: string; size: string; note: string; shape: 'wide' | 'side' | 'half'; label: string }

const FILMS: readonly Card[] = [
  {
    name: 'track',
    title: 'One look',
    text: 'The product as an object: tokens wait on a track, one look, one goes through. For a stage, a header or an ad.',
    size: '1920 x 1080, 7 seconds',
    note: 'The first picture shows four token outlines, not three. The token lifts off the track as it enters the window, and the next one starts moving early.',
    shape: 'wide',
    label: 'Glass tokens on a white track. One rolls into the round window of a white machine and passes.',
  },
  {
    name: 'gate',
    title: 'The check',
    text: 'The whole idea in six seconds: a token arrives, the owl looks, the ring lights up, the token goes on.',
    size: '1600 x 900, 6 seconds',
    note: "The ring lights up three times, not once, and the shape of the owl's head changes a little while it looks down.",
    shape: 'side',
    label: 'A token rolls along a rail into the gate, the owl on top looks down at it, the ring lights up and the token rolls on.',
  },
  {
    name: 'owl-idle',
    title: 'The owl, alive',
    text: 'It breathes, blinks and looks to the side. For a page where the owl has nothing to report.',
    size: '880 x 880, 6 seconds',
    note: 'One slow blink, then a single short one. The violet rims go under the lids when the eyes close.',
    shape: 'half',
    label: 'The A-Identity owl stands, blinks slowly, looks to the side and back.',
  },
]

function Links({ name }: { name: FilmName }) {
  const cls = 'inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]'
  return (
    <p className="mt-2 flex flex-wrap gap-x-5 text-[15px]">
      <a href={`/film/${name}.mp4`} download className={cls}>
        MP4
      </a>
      <a href={`/film/${name}.webm`} download className={cls}>
        WebM
      </a>
      <a href={`/film/${name}.webp`} download className={cls}>
        Still
      </a>
    </p>
  )
}

/** The GIF only loads when somebody asks for it: it weighs as much as two of the films. */
function Gif() {
  const [on, setOn] = useState(false)
  return (
    <figure className="flex flex-col overflow-hidden rounded-[32px] bg-card">
      <div className="relative aspect-square bg-[#f2f2ee]">
        <img
          src={on ? '/owl/owl-blink.gif' : '/owl/neutral-1040.webp'}
          alt="The owl closes and opens its eyes"
          loading="lazy"
          decoding="async"
          className={cn('h-full w-full', on ? 'object-cover' : 'object-contain p-[9%]')}
        />
        <button
          type="button"
          onClick={() => setOn((v) => !v)}
          aria-label={on ? 'Stop the picture' : 'Play the picture'}
          className="absolute bottom-4 right-4 grid h-11 w-11 place-items-center rounded-full bg-ink/[0.07] text-ink transition-colors hover:bg-ink/[0.14] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
        >
          {on ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" className="translate-x-px" />}
        </button>
      </div>
      <figcaption className="flex flex-1 flex-col p-7 sm:p-8">
        <h3 className="text-2xl font-semibold tracking-[-0.02em]">The blink, as a GIF</h3>
        <p className="mt-2 max-w-[44ch] text-[17px] leading-snug text-foreground/75">For chats, forums and mails that take no film. Nine pictures, a little over two seconds, 720 KB.</p>
        <p className="mt-auto pt-3 text-[15px]">
          <a href="/owl/owl-blink.gif" download className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
            GIF
          </a>
        </p>
      </figcaption>
    </figure>
  )
}

export default function FilmShelf() {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {FILMS.map((f) => (
        <figure
          key={f.name}
          className={cn(
            'flex flex-col overflow-hidden rounded-[32px] bg-card',
            f.shape !== 'half' && 'lg:col-span-2',
            f.shape === 'side' && 'lg:grid lg:grid-cols-[1.85fr_1fr]',
          )}
        >
          <Film name={f.name} label={f.label} className={cn('bg-[#f2f2ee]', f.shape === 'half' ? 'aspect-square' : 'aspect-video')} videoClassName="object-cover" />
          <figcaption className={cn('flex flex-1 flex-col p-7 sm:p-8', f.shape === 'wide' && 'lg:grid lg:grid-cols-2 lg:gap-x-12')}>
            <div>
              <h3 className="text-2xl font-semibold tracking-[-0.02em]">{f.title}</h3>
              <p className="mt-2 max-w-[48ch] text-[17px] leading-snug text-foreground/75">{f.text}</p>
              <p className="mt-3 text-[15px] text-foreground/70">{f.size}, no sound</p>
            </div>
            <div className={cn(f.shape !== 'wide' && 'mt-auto', 'pt-4 lg:pt-0')}>
              <p className="max-w-[52ch] text-[15px] leading-normal text-foreground/75">
                <span className="font-medium text-foreground">Good to know: </span>
                {f.note}
              </p>
              <Links name={f.name} />
            </div>
          </figcaption>
        </figure>
      ))}
      <Gif />
    </div>
  )
}
