export const COLOURS = {
  white: { name: 'white', hex: '#ffffff' },
  sand: { name: 'sand', hex: '#dcc59d' },
  grey: { name: 'grey', hex: '#a9adb5' },
  black: { name: 'black', hex: '#3b3a40' },
  brown: { name: 'brown', hex: '#96694a' },
  red: { name: 'red', hex: '#d9483b' },
  coral: { name: 'coral', hex: '#ff8a70' },
  yellow: { name: 'yellow', hex: '#f2b83a' },
  green: { name: 'green', hex: '#3f9a72' },
  teal: { name: 'teal', hex: '#2fa3a0' },
  blue: { name: 'pale blue', hex: '#8fc4ee' },
  denim: { name: 'denim blue', hex: '#6a8fc0' },
  navy: { name: 'navy', hex: '#3d5488' },
  purple: { name: 'purple', hex: '#8a62b8' },
  pink: { name: 'pink', hex: '#f09ab0' },
} as const

export type Colour = keyof typeof COLOURS

export interface Garment {
  name: string
  /** Takes "these" instead of "this", such as shorts. */
  many?: boolean
  price: number
  /** 0 is for lazing about, 3 is for a job interview. */
  smart: number
}

const garment = (name: string, price: number, smart: number, many = false): Garment => ({ name, price, smart, many })

/** Everything anyone can wear, by where it goes. */
export const CLOTHES = {
  top: {
    tee: garment('T-shirt', 18, 0),
    stripes: garment('striped top', 24, 1),
    shirt: garment('shirt', 34, 3),
    sweater: garment('sweater', 38, 1),
    hoodie: garment('hoodie', 36, 0),
  },
  bottom: {
    trousers: garment('trousers', 36, 2, true),
    wide: garment('wide trousers', 40, 2, true),
    shorts: garment('shorts', 22, 0, true),
    skirt: garment('skirt', 32, 2),
    long: garment('long skirt', 42, 2),
  },
  shoes: {
    trainers: garment('trainers', 45, 0, true),
    loafers: garment('loafers', 55, 3, true),
    boots: garment('boots', 65, 1, true),
  },
  jacket: {
    bomber: garment('bomber jacket', 75, 1),
    blazer: garment('blazer', 90, 3),
    coat: garment('long coat', 110, 2),
    apron: garment('apron', 16, 0),
  },
  hat: {
    cap: garment('cap', 18, 0),
    beanie: garment('beanie', 16, 0),
  },
  neck: {
    scarf: garment('scarf', 20, 1),
    necklace: garment('necklace', 60, 2),
  },
  glasses: {
    glasses: garment('glasses', 40, 1, true),
  },
  bag: {
    bag: garment('shoulder bag', 48, 1),
  },
} as const satisfies Record<string, Record<string, Garment>>

export type Slot = keyof typeof CLOTHES

export const SLOTS = Object.keys(CLOTHES) as Slot[]

/** What nobody goes out without. */
export const NEEDED = ['top', 'bottom', 'shoes'] as const satisfies Slot[]

export interface Piece {
  slot: Slot
  kind: string
  colour: Colour
}

export type Outfit = Partial<Record<Slot, Piece>>

/** Something someone owns, and how good they feel in it. */
export interface Owned extends Piece {
  /** From -5 (never again) to 5 (a favourite). Compliments and insults move it. */
  liked: number
}

export const garmentOf = (piece: Piece): Garment => (CLOTHES[piece.slot] as Record<string, Garment>)[piece.kind]!

/** "red coat", "denim blue shorts". */
export const pieceName = (piece: Piece) => `${COLOURS[piece.colour].name} ${garmentOf(piece).name}`

/** "a red coat", "denim blue shorts". */
export function aPiece(piece: Piece) {
  const name = pieceName(piece)

  return garmentOf(piece).many ? name : `a ${name}`
}

export const samePiece = (a: Piece, b: Piece) => a.slot === b.slot && a.kind === b.kind && a.colour === b.colour

export function isPiece(value: unknown, slot: Slot): value is Piece {
  if (!value || typeof value !== 'object') return false

  const piece = value as Piece

  return (
    piece.slot === slot &&
    typeof piece.kind === 'string' &&
    typeof piece.colour === 'string' &&
    Object.hasOwn(CLOTHES[slot], piece.kind) &&
    Object.hasOwn(COLOURS, piece.colour)
  )
}

/** Puts an outfit together from short notes, such as `{ top: 'tee red' }`. */
export function outfit(notes: Partial<Record<Slot, string>>): Outfit {
  return Object.fromEntries(
    (Object.entries(notes) as [Slot, string][]).map(([slot, note]) => {
      const [kind, colour] = note.split(' ') as [string, Colour]

      return [slot, { slot, kind, colour }]
    }),
  )
}

export const PLAIN_OUTFIT = outfit({ top: 'sweater coral', bottom: 'trousers navy', shoes: 'trainers white' })
