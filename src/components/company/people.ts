import { CONTACT } from '../../lib/brand'

/**
 * Everybody behind the company, the five of us. /manifesto shows them, and on /contact a visitor can
 * write to each of them instead of filling in the form. `picture` names the two files under
 * public/people.
 */
export const PEOPLE = [
  { name: 'Aybars Dorman', role: 'CEO', address: CONTACT.ceo, picture: 'aybars-dorman' },
  { name: 'Meriç Cintosun', role: 'CTO', address: 'meric@a-identity.xyz', picture: 'meric-cintosun' },
  { name: 'Müge Ayşe Polat', role: 'Head of Brand and Strategy', address: 'muge@a-identity.xyz', picture: 'muge-ayse-polat' },
  { name: 'Ezgin Akyürek', role: 'Blockchain Developer', address: 'ezgin@a-identity.xyz', picture: 'ezgin-akyurek' },
  { name: 'Ensar Mert Günay', role: 'Marketing & Growth', address: 'mert@a-identity.xyz', picture: 'ensar-mert-gunay' },
] as const
