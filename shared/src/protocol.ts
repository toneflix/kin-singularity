import type { Kinship } from './asks.ts'
import type { Entry, EntryAnswer, Methods, Service } from './accounts.ts'
import type { ContentSettings } from './content.ts'
import type { NewLife } from './creation.ts'
import type { PeoplePage, PeopleQuery } from './people.ts'
import type { HomeView } from './property.ts'
import type { VehicleView } from './vehicles.ts'
import type { CityGlance, PersonDetail, PersonGlance, StoryEvent } from './types.ts'

export const WHISPER_MAX = 140
export const WHISPERS_PER_DAY = 3
export const GIFT_MAX = 5000

export type FromClient =
  | Entry
  | { t: 'hello'; token: string }
  | { t: 'signout' }
  | { t: 'methods' }
  | { t: 'connect'; ticket: string; key: string }
  | { t: 'disconnect'; service: Service }
  | { t: 'content'; content: ContentSettings }
  | { t: 'open'; id: string | null }
  | ({ t: 'people' } & PeopleQuery)
  | { t: 'homes' }
  | { t: 'vehicles' }
  /** Buys a vehicle from the showroom for a character. */
  | { t: 'treat'; id: string; vehicle: string }
  | { t: 'story'; before: number }
  | { t: 'whisper'; id: string; text: string }
  | { t: 'gift'; id: string; amount: number }
  | { t: 'personality'; id: string; markdown: string }
  | { t: 'undo'; id: string; change: number }
  | { t: 'claim'; id: string }
  | { t: 'create'; life: NewLife }
  | { t: 'ask'; mine: string; theirs: string; as: Kinship }
  | { t: 'answer'; id: number; yes: boolean }
  | { t: 'dismiss'; id: number }
  | { t: 'draft'; id: number }

export type FromServer =
  | EntryAnswer
  | { t: 'methods'; methods: Methods }
  | { t: 'content'; content: ContentSettings }
  | {
      t: 'welcome'
      world: string
      handler: string
      content: ContentSettings
      people: PersonGlance[]
      city: CityGlance
      events: StoryEvent[]
    }
  | { t: 'pulse'; people: PersonGlance[]; city: CityGlance; events: StoryEvent[] }
  | { t: 'person'; person: PersonDetail }
  | { t: 'people'; page: PeoplePage }
  | { t: 'homes'; homes: HomeView[] }
  | { t: 'vehicles'; vehicles: VehicleView[] }
  | { t: 'older'; events: StoryEvent[] }
  | { t: 'born'; id: string; message: string }
  | { t: 'draft'; life: NewLife }
  | { t: 'done'; what: FromClient['t']; message: string }
  | { t: 'sorry'; what: FromClient['t']; message: string }
