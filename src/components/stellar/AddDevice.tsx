import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { PASSKEY_STEP_LABEL, addDevice, passkeyErrorMessage, type AddDeviceOutcome, type PasskeyNetwork, type PasskeyStep } from '../../lib/stellar/passkey'
import { BTN_QUIET, INPUT, LABEL } from './bits'
import DeviceSummary from './DeviceSummary'
import TxResult from './TxResult'

/**
 * "Add another device" (D3.8): a second passkey, on its own context rule, so either device
 * can sign alone.
 *
 * The rule is the point. The new key is NEVER added beside the first one on rule 0: a rule
 * with two signers and no policy needs both of them, which would make losing either device
 * fatal instead of survivable. The existing passkey authorizes the change, the relay pays
 * the fee, and the recovery badge re-reads the account afterwards.
 */
export default function AddDevice({ net, disabled, onAdded }: { net: PasskeyNetwork; disabled?: boolean; onAdded: () => void }) {
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState<PasskeyStep | null>(null)
  const [result, setResult] = useState<AddDeviceOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    if (disabled) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const r = await addDevice(net, { label: label.trim() || null, onStep: setStep })
      setResult(r)
      if (r.ok) onAdded()
    } catch (e) {
      setError(passkeyErrorMessage(e))
    } finally {
      setBusy(false)
      setStep(null)
    }
  }

  return (
    <div className="grid gap-4">
      <p className="max-w-[60ch] text-body text-foreground/80">
        Use a phone, a security key or another password manager. You approve it on the device you use now, and after that either
        one can open your account alone. Do not pick the password manager that already holds your first key: if you lose it, you
        lose both.
      </p>
      <div className="sm:max-w-[18rem]">
        <label className={LABEL} htmlFor="stellar-device-label">
          Name for the new device (optional)
        </label>
        <input
          id="stellar-device-label"
          type="text"
          maxLength={20}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="work laptop"
          className={INPUT}
          disabled={busy || disabled}
        />
      </div>
      <div>
        <button type="button" onClick={run} disabled={busy || disabled} className={BTN_QUIET}>
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? `${step ? PASSKEY_STEP_LABEL[step] : 'Working'}...` : 'Add another device'}
        </button>
      </div>
      {result && (
        <div className="grid gap-3">
          {result.ok && <p className="text-small text-ok">Added. Either device can now open this account on its own.</p>}
          {result.device && <DeviceSummary device={result.device} label={label.trim() || null} />}
          <TxResult net={net} write={result.write} what="The new device" />
          {!result.ok && result.credentialId && (
            <p className="text-small text-warn">
              That device made a key, but the key does not open this account. You can delete it in the settings of that device, or try
              again.
            </p>
          )}
        </div>
      )}
      {error && <p className="text-small text-danger">{error}</p>}
    </div>
  )
}
