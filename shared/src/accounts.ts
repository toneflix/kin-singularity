export const HANDLER_NAME_MIN = 3
export const HANDLER_NAME_MAX = 24
export const PASSWORD_MIN = 10
export const PASSWORD_MAX = 200

/** What someone sends to get a key to the world. */
export type Entry =
  | { t: 'signup'; name: string; password: string; code: string; adult: boolean }
  | { t: 'signin'; name: string; password: string }
  | { t: 'recover'; name: string; recovery: string; password: string }

/** A way back in. `recovery` is only there when a new recovery code has been made. */
export interface Pass {
  name: string
  token: string
  recovery: string | null
}
