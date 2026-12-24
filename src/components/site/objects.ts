/**
 * The six object pictures, each with the one thing it stands for. They are lit on exactly the
 * brand ink, so on an ink ground they have no edges.
 *
 * `box` is where the object itself lies in its picture (left, right, top, foot, as shares of the
 * picture), measured from the files. With it every object can stand exactly on the rail and all
 * six can be drawn equally large, although they are not equally large in their pictures.
 */
export type ObjectName = 'agent' | 'reason' | 'safe' | 'switch' | 'record' | 'plug'

type Box = readonly [left: number, right: number, top: number, foot: number]

export const OBJECTS: Record<ObjectName, { alt: string; idea: string; box: Box }> = {
  agent: { alt: 'A small clay block with one violet light, about to send a token down a short track', idea: 'An agent about to pay', box: [0.286, 0.703, 0.369, 0.746] },
  reason: { alt: 'A clay token with a paper tag tied to it by a violet thread', idea: 'An answer that carries its reason', box: [0.314, 0.708, 0.31, 0.755] },
  safe: { alt: 'An open, empty round safe with violet light inside', idea: 'We never hold the money', box: [0.238, 0.802, 0.318, 0.741] },
  switch: { alt: 'A large clay lever with a violet knob', idea: 'The final decision is yours', box: [0.233, 0.74, 0.264, 0.792] },
  record: { alt: 'A stack of clay discs, the top one edged in violet', idea: 'A record of every check', box: [0.27, 0.727, 0.377, 0.739] },
  plug: { alt: 'A clay plug a moment before it meets its socket, violet light between them', idea: 'It connects to the agent you already run', box: [0.21, 0.767, 0.399, 0.67] },
}
