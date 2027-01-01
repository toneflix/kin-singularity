/** How someone has been feeling over the last few days, which is slower to change than a mood. */
export const SPIRITS = [
  { id: 'low', from: 0, name: 'Feeling low', text: 'Company and a bit of fun would do them good.' },
  { id: 'steady', from: 42, name: 'Getting by', text: 'Some good days, some bad ones.' },
  { id: 'bright', from: 75, name: 'In good spirits', text: 'Life’s treating them well lately.' },
] as const

export type SpiritsId = (typeof SPIRITS)[number]['id']
