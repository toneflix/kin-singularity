import type { NewLife } from './creation.ts'
import type { HomeView } from './property.ts'
import type { CityGlance, PersonDetail, PersonGlance, StoryEvent } from './types.ts'

export const WHISPER_MAX = 140
export const WHISPERS_PER_DAY = 3
export const GIFT_MAX = 5000

export type FromClient =
  | { t: 'hello'; code: string }
  | { t: 'open'; id: string | null }
  | { t: 'homes' }
  | { t: 'story'; before: number }
  | { t: 'whisper'; id: string; text: string }
  | { t: 'gift'; id: string; amount: number }
  | { t: 'personality'; id: string; markdown: string }
  | { t: 'undo'; id: string; change: number }
  | { t: 'create'; life: NewLife }

export type FromServer =
  | { t: 'denied'; reason: string }
  | { t: 'welcome'; world: string; people: PersonGlance[]; city: CityGlance; events: StoryEvent[] }
  | { t: 'pulse'; people: PersonGlance[]; city: CityGlance; events: StoryEvent[] }
  | { t: 'person'; person: PersonDetail }
  | { t: 'homes'; homes: HomeView[] }
  | { t: 'older'; events: StoryEvent[] }
  | { t: 'born'; id: string; message: string }
  | { t: 'done'; what: FromClient['t']; message: string }
  | { t: 'sorry'; what: FromClient['t']; message: string }
