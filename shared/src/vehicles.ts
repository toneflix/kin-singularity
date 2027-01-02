import type { Model, Property } from './property.ts'

export interface VehicleModel extends Model {
  /** Where it goes, and where it's sold and hired out. */
  on: 'land' | 'water'
  /** How old someone has to be to use it. */
  from: number
  /** How many times faster than walking it is. */
  speed: number
  /** Whether it keeps the rain off. */
  roof: boolean
  /** What using it adds to someone's standing. */
  pride: number
  colours: readonly string[]
  /** Who makes it, in the same order as the colours. */
  brands: readonly string[]
  /** False for a vehicle that only comes with a job. */
  sold: boolean
}

/** For vehicles, `rent` is for a day. */
export const VEHICLES = {
  bicycle: {
    name: 'bicycle',
    about: 'Two wheels and a basket. Fine for children too',
    price: 120,
    rent: 5,
    on: 'land',
    from: 5,
    speed: 3,
    roof: false,
    pride: 0,
    colours: ['yellow', 'red', 'teal'],
    brands: ['Tafi', 'Sauri', 'Solafe'],
    sold: true,
  },
  scooter: {
    name: 'scooter',
    about: 'Small, loud and easy to park',
    price: 450,
    rent: 18,
    on: 'land',
    from: 18,
    speed: 6,
    roof: false,
    pride: 1,
    colours: ['teal', 'red', 'yellow'],
    brands: ['Sauri', 'Tafi', 'Ijeva'],
    sold: true,
  },
  runabout: {
    name: 'car',
    about: 'Four seats and a roof that doesn’t leak',
    price: 1400,
    rent: 50,
    on: 'land',
    from: 18,
    speed: 8,
    roof: true,
    pride: 3,
    colours: ['red', 'blue', 'teal'],
    brands: ['Ijeva', 'Sauri', 'Solafe'],
    sold: true,
  },
  tourer: {
    name: 'open-top car',
    about: 'Nobody needs one. Everybody looks',
    price: 2900,
    rent: 95,
    on: 'land',
    from: 18,
    speed: 9,
    roof: true,
    pride: 6,
    colours: ['cream', 'blue', 'red'],
    brands: ['Solafe', 'Ijeva', 'Sauri'],
    sold: true,
  },
  taxi: {
    name: 'taxi',
    about: 'It belongs to the city, and comes with the job',
    price: 1400,
    rent: 0,
    on: 'land',
    from: 18,
    speed: 8,
    roof: true,
    pride: 0,
    colours: ['yellow'],
    brands: ['Ijeva'],
    sold: false,
  },
  motorboat: {
    name: 'motorboat',
    about: 'Good for fishing, and for getting away from people',
    price: 800,
    rent: 30,
    on: 'water',
    from: 18,
    speed: 1,
    roof: false,
    pride: 2,
    colours: ['white', 'blue', 'red'],
    brands: ['Ruwa', 'Ruwa', 'Olavela'],
    sold: true,
  },
  sailboat: {
    name: 'sailing boat',
    about: 'One mast, two bunks and no hurry at all',
    price: 1900,
    rent: 65,
    on: 'water',
    from: 18,
    speed: 1,
    roof: false,
    pride: 5,
    colours: ['white', 'red', 'teal'],
    brands: ['Olavela', 'Ruwa', 'Olavela'],
    sold: true,
  },
} as const satisfies Record<string, VehicleModel>

export type VehicleModelId = keyof typeof VEHICLES

export const vehicleModel = (id: VehicleModelId): VehicleModel => VEHICLES[id]

/** "a scooter", "an open-top car". */
export function aVehicle(id: VehicleModelId) {
  const { name } = vehicleModel(id)

  return `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`
}

/** Who made a vehicle. */
export function vehicleBrand({ model, colour }: Riding) {
  const { brands, colours } = vehicleModel(model)

  return brands[colours.indexOf(colour)] ?? brands[0]!
}

/** What a second-hand vehicle is worth, as a share of a new one. */
export const SECOND_HAND = 0.7

export interface Vehicle extends Property {
  kind: 'vehicle'
  model: VehicleModelId
  colour: string
  /** When today's hire runs out, or null when it isn't hired. */
  until: number | null
  used: boolean
  /** What it'll cost to fix, or 0 when it runs. */
  repair: number
}

/** A vehicle as anyone can see it. */
export interface VehicleView {
  id: string
  name: string
  model: VehicleModelId
  colour: string
  owner: { id: string; name: string }
  user: { id: string; name: string } | null
  hired: boolean
  /** Whether someone could hire it right now. */
  free: boolean
  rent: number
  asking: number | null
  used: boolean
  broken: boolean
}

/** What someone is getting about in. */
export interface Riding {
  model: VehicleModelId
  colour: string
}
