import { CONTACT } from '../../lib/brand'

/** The people behind the company, for a visitor who would rather write to one of them. */
export const PEOPLE = [
  { name: 'Aybars Dorman', role: 'CEO', address: CONTACT.ceo },
  { name: 'Meriç Cintosun', role: 'CTO', address: 'meric@a-identity.xyz' },
  { name: 'Müge Ayşe Polat', role: 'Head of Brand and Strategy', address: 'muge@a-identity.xyz' },
] as const
