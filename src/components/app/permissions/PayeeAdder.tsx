import { useState } from 'react'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'

/**
 * Adds one receiver to the list. Kept apart from the switches because it is the one control
 * here that takes free text, so it owns its own validation.
 */
export default function PayeeAdder({ onAdd }: { onAdd: (v: string) => void }) {
  const [v, setV] = useState('')
  const add = () => {
    const t = v.trim()
    if (t) {
      onAdd(t)
      setV('')
    }
  }
  return (
    <div className="mt-4">
      <label htmlFor="payee-add" className="text-[15px] font-medium">Add a receiver</label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          id="payee-add"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="0x address or agent://<id>"
          spellCheck={false}
          autoCapitalize="off"
          className="min-w-0 flex-1 basis-[200px] font-mono text-[15px]"
        />
        <Button type="button" variant="secondary" onClick={add} disabled={!v.trim()} className="min-h-12">
          Add
        </Button>
      </div>
    </div>
  )
}
