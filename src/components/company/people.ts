import { CONTACT } from '../../lib/brand'

/** The three a visitor can write to straight from /contact, instead of filling in the form. */
export const WRITE_TO = [
  { name: 'Aybars Dorman', role: 'CEO', address: CONTACT.ceo, picture: 'aybars-dorman' },
  { name: 'Meriç Cintosun', role: 'CTO', address: 'meric@a-identity.xyz', picture: 'meric-cintosun' },
  { name: 'Müge Ayşe Polat', role: 'Head of Brand and Strategy', address: 'muge@a-identity.xyz', picture: 'muge-ayse-polat' },
] as const

/** Everybody behind the company, for /manifesto. `picture` names the two files under public/people. */
export const PEOPLE = [
  ...WRITE_TO,
  { name: 'Ezgin Akyürek', role: 'Blockchain Developer', address: 'ezgin@a-identity.xyz', picture: 'ezgin-akyurek' },
  { name: 'Ensar Mert Günay', role: 'Marketing & Growth', address: 'mert@a-identity.xyz', picture: 'ensar-mert-gunay' },
] as const
