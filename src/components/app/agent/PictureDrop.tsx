import type { ReactNode } from 'react'
import { ImageUp, Loader2 } from 'lucide-react'
import { cn } from '../../../lib/utils'

/**
 * Where a picture goes in: press anywhere on it, or drop a file on it. The dashed line is the one
 * line around a block in the console, because it is what a drop target looks like everywhere.
 *
 * It holds no state. The wizard, the image card and the profile all give it a picture and a handler.
 */
export default function PictureDrop({ preview, title, help, busy, disabled = busy, onFile }: { preview?: ReactNode; title: string; help: string; busy?: boolean; disabled?: boolean; onFile: (file: File | undefined) => void }) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-5 rounded-[20px] border-2 border-dashed border-foreground/25 p-4 transition-colors duration-150 focus-within:ring-2 focus-within:ring-ring hover:border-foreground/45 hover:bg-foreground/[0.03] sm:p-5',
        disabled && 'pointer-events-none opacity-60',
      )}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!disabled) onFile(e.dataTransfer.files?.[0])
      }}
    >
      {preview ?? (
        <span aria-hidden="true" className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-[20px] bg-foreground/[0.07] text-foreground/75">
          <ImageUp size={26} />
        </span>
      )}
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[17px] font-medium">
          {busy && <Loader2 size={17} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
          {title}
        </span>
        <span className="mt-1 block text-[15px] leading-snug text-foreground/75">{help}</span>
      </span>
      <input type="file" accept="image/*" className="sr-only" disabled={disabled} onChange={(e) => onFile(e.target.files?.[0])} />
    </label>
  )
}
