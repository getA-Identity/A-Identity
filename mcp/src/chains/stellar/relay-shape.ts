/**
 * What a fee-sponsoring relay request CONTAINS, described in plain strings.
 *
 * Deliberately free of `@stellar/stellar-sdk`, even as a type. `relay.ts` is the one place
 * that decodes the XDR into this shape, and `mcp/src/stellar/stellar-passkey.ts` decides over it
 * without the SDK in scope, the same split `stellar-vault.ts` keeps with the adapter. Both
 * import from here, so the two cannot drift on what an inspection looks like.
 *
 * Every `*Xdr` field is the base64 of the decoded structure re-encoded, kept so a decision
 * can ask "is this authorization entry FOR this host function" by byte equality rather than
 * by re-deriving semantics that the host defines and we do not.
 */

/** One node of an authorization tree, or the host function itself, as a plain record. */
export type RelayInvocation =
  | { kind: 'contract-fn'; contract: string; method: string; argsXdr: string }
  | { kind: 'create-contract-v2'; wasmHash: string | null; createXdr: string }
  | { kind: 'create-contract'; createXdr: string }

/** One SorobanAuthorizationEntry: who authorizes, and the exact tree they authorize. */
export type RelayAuth = {
  /** `address` is a signed entry for a named address, and `address-v2` is the same entry on
   *  the CAP-71-02 arm, whose signature payload also names that address: a decision treats
   *  the two alike. `address-with-delegates` adds delegated signers (CAP-71-01) and is refused
   *  by name. `source-account` defers to the envelope's signature, which on a relayer-built
   *  envelope is the RELAYER's account. `other` is an arm this decoder does not know. */
  credentials: 'address' | 'address-v2' | 'address-with-delegates' | 'source-account' | 'other'
  /** The authorizing address, for address credentials (with delegates, the top-level one).
   *  Null otherwise. */
  address: string | null
  root: RelayInvocation
  /** Every invocation below the root, depth first, flattened. */
  sub: RelayInvocation[]
}

/**
 * A smart-account signer as it appears in a call's arguments, decoded to plain strings.
 *
 * `external` is a key checked by a verifier contract (a WebAuthn passkey when the verifier
 * is the registry's WebAuthn verifier, an Ed25519 key when it is the Ed25519 one); its key
 * bytes are kept as hex so a decision can compare them without the SDK. `delegated` is a
 * Stellar address that authorizes by its own require_auth.
 */
export type RelaySigner =
  | { kind: 'external'; verifier: string; keyHex: string }
  | { kind: 'delegated'; address: string }
  | { kind: 'unknown' }

/** Which calls a context rule applies to: every call, one contract's, or one wasm's deploys. */
export type RelayContextType = 'default' | 'call-contract' | 'create-contract' | 'unknown'

/**
 * A smart account changing its OWN signer set, the one administrative shape this relay
 * reads closely enough to decide on. Present only when the invocation targets the method
 * by name and its arguments decode into the OpenZeppelin account's own types; anything
 * else stays null and is refused as an unknown shape.
 */
export type RelayAccountAdmin =
  | {
      method: 'add_context_rule'
      contextType: RelayContextType
      name: string | null
      validUntil: number | null
      signers: RelaySigner[]
      /** How many policies the new rule would install. */
      policies: number
    }
  | { method: 'add_signer'; contextRuleId: number | null; signer: RelaySigner }

/** The host function the relayer is asked to wrap in a transaction and pay for. */
export type RelayFunc =
  | {
      kind: 'create-contract-v2'
      /** Hex sha256 of the wasm the new contract would run; null when the executable is not wasm. */
      wasmHash: string | null
      /** The address the contract id derives from, when the preimage is address based. */
      deployer: string | null
      createXdr: string
      constructorArgs: number
      /**
       * The constructor arguments read as the OpenZeppelin account's own
       * `__constructor(signers: Vec<Signer>, policies: Map<Address, Val>)`, which installs
       * them as the account's Default rule. Null when they do not decode as exactly those two,
       * which the decision refuses rather than guessing at. Read closely because the
       * constructor calls into every External signer's verifier and every policy contract
       * the arguments name, inside a deploy the relayer pays for.
       */
      account: { signers: RelaySigner[]; policies: number } | null
    }
  | {
      kind: 'invoke'
      contract: string
      method: string
      /** Arguments decoded to plain values where the SDK can; a base64 ScVal where it cannot. */
      args: unknown[]
      argsXdr: string
      /** Present when this is a smart account's `execute(target, target_fn, target_args)`. */
      execute: { target: string; targetFn: string; targetArgs: unknown[] } | null
      /** Present when this is `add_context_rule` or `add_signer` with arguments that decode. */
      admin: RelayAccountAdmin | null
    }
  | { kind: 'other'; what: string }

export type RelayInspection =
  | { ok: false; code: 'bad_request' | 'wrong_network'; reason: string }
  | {
      ok: true
      /** `func-auth` is the kit's `{ func, auth }`; `xdr` is a whole signed envelope to fee-bump. */
      carrier: 'func-auth' | 'xdr'
      func: RelayFunc
      auth: RelayAuth[]
      /** Only on the `xdr` carrier: the envelope's own facts. */
      envelope: { source: string; signatures: number; sourceSigned: boolean } | null
    }
