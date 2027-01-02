export type Body = 'soft' | 'strong' | 'child' | 'baby'
export type Act = 'stand' | 'walk' | 'run' | 'ride' | 'scoot' | 'sit' | 'drive' | 'carry' | 'crawl' | 'mount' | 'board'

/** One part of someone or something. Anything with a colour is stored plain, then coloured in. */
export interface Layer {
  name: string
  colour?: string
  glow?: string
  /** One colour all over that doesn't shine, such as eyelids. */
  plain?: boolean
}

/** What someone's figure is put together from. */
export interface Dressed {
  /** Whose figure it is. Passers-by have none. */
  id?: string
  body: Body
  layers: Layer[]
  /** How big they are next to an average grown-up with this body. */
  size: number
  umbrella?: string
}
