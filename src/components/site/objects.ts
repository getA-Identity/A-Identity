/**
 * The six object pictures, each with the one thing it stands for. They are lit on exactly the
 * brand ink, so on an ink block they have no edges.
 */
export type ObjectName = 'agent' | 'reason' | 'safe' | 'switch' | 'record' | 'plug'

export const OBJECTS: Record<ObjectName, { alt: string; idea: string }> = {
  agent: { alt: 'A small clay block with one violet light, about to send a token down a short track', idea: 'An agent about to pay' },
  reason: { alt: 'A clay token with a paper tag tied to it by a violet thread', idea: 'An answer that carries its reason' },
  safe: { alt: 'An open, empty round safe with violet light inside', idea: 'We never hold the money' },
  switch: { alt: 'A large clay lever with a violet knob', idea: 'The final decision is yours' },
  record: { alt: 'A stack of clay discs, the top one edged in violet', idea: 'A record of every check' },
  plug: { alt: 'A clay plug a moment before it meets its socket, violet light between them', idea: 'It connects to the agent you already run' },
}
