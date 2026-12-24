import { deviceClassLabel, providerLabel, type DeviceMeta } from '../../lib/stellar/passkey'

/**
 * Where the passkey lives, in the words the authenticator gave us (D3.3). Everything here
 * is self-reported at registration and unattested, so it is labelled as reported, and the
 * flags are shown raw beside the sentence so a reader can check the sentence.
 */
export default function DeviceSummary({ device, label }: { device: DeviceMeta | null; label?: string | null }) {
  if (!device) {
    return (
      <p className="text-small text-foreground/75">
        {label ? `You named this device "${label}". ` : ''}This browser does not know which device made your key. It was made somewhere
        else, or before this page kept a note of it. The network does not know either.
      </p>
    )
  }
  const f = device.flags
  return (
    <div className="grid gap-1.5 text-small text-foreground/80">
      <p>
        <span className="font-semibold text-foreground">Where your key is kept: {deviceClassLabel(device)}</span>
        {label ? <span>. You named it "{label}"</span> : null}.
      </p>
      <p data-dev>
        For developers. Provider: {providerLabel(device)}. Attachment: {device.attachment ?? 'not reported'}. Transports:{' '}
        {device.transports.length ? device.transports.join(', ') : 'not reported'}.
        {f ? ` Flags: backup eligible ${f.BE ? 'yes' : 'no'}, backed up ${f.BS ? 'yes' : 'no'}, user verified ${f.UV ? 'yes' : 'no'}.` : ' Flags: not reported.'}
      </p>
      <p className="text-foreground/75">This is what your device told us when it made the key. Nobody has checked it, and the network cannot see it.</p>
    </div>
  )
}
