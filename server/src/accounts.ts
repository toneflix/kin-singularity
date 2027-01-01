import { randomUUID } from 'node:crypto'
import {
  HANDLER_NAME_MAX,
  HANDLER_NAME_MIN,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type Entry,
  type Pass,
} from '@singularity/shared'
import type { AccountStore, Handler } from './accountstore.ts'
import { Guard } from './guard.ts'
import { checkPassword, digest, hashPassword, newRecoveryCode, newToken, plainRecoveryCode, same } from './passwords.ts'
import { Sorry } from './sorry.ts'

const SESSION_MS = 30 * 24 * 60 * 60_000
const TRIES_PER_ADDRESS = 10
const TRIES_PER_NAME = 30
const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]*$/u

const text = (x: unknown) => (typeof x === 'string' ? x : '')

const nameOf = (x: unknown) => text(x).slice(0, 200).normalize('NFKC').replace(/\s+/g, ' ').trim()

const keyOf = (name: string) => name.toLowerCase()

/** Everyone who plays: who they are, and how they get in. */
export class Accounts {
  private readonly store: AccountStore
  private readonly code: string
  private readonly guard = new Guard()

  constructor(store: AccountStore, accessCode: string) {
    this.store = store
    this.code = accessCode
  }

  /** Signs someone up, in or back in. Returns the handler and what they need to come back. */
  async enter(m: Entry, address: string): Promise<{ handler: Handler; pass: Pass }> {
    const keys = [
      [`from ${address}`, TRIES_PER_ADDRESS],
      ...(m.t === 'signup' ? [] : [[`for ${keyOf(nameOf(m.name))}`, TRIES_PER_NAME]]),
    ] as [string, number][]

    if (!keys.every(([key, most]) => this.guard.take(key, most)))
      throw new Sorry('That’s too many tries. Wait ten minutes and try again.')

    const entered = await (m.t === 'signup' ? this.signUp(m) : m.t === 'signin' ? this.signIn(m) : this.recover(m))

    if (m.t !== 'signup') for (const [key] of keys) this.guard.giveBack(key)

    return entered
  }

  /** Who a token belongs to, or null if it has run out. */
  async resume(token: unknown): Promise<Handler | null> {
    if (typeof token !== 'string' || token.length !== 43) return null

    const now = Date.now()

    return this.store.useSession(digest(token), now, now + SESSION_MS)
  }

  signOut(token: string) {
    return this.store.dropSession(digest(token))
  }

  private async signUp(m: Extract<Entry, { t: 'signup' }>) {
    const name = nameOf(m.name)
    const password = this.newPassword(m.password)

    if (this.code && !same(text(m.code).trim(), this.code)) throw new Sorry('That access code isn’t right.')
    if (m.adult !== true) throw new Sorry('You have to be 18 or older to play.')
    if (name.length < HANDLER_NAME_MIN || name.length > HANDLER_NAME_MAX || !NAME.test(name))
      throw new Sorry(
        `Pick a name with ${HANDLER_NAME_MIN} to ${HANDLER_NAME_MAX} letters or numbers. Spaces, dots and dashes are fine too.`,
      )

    const recovery = newRecoveryCode()
    const handler: Handler = {
      id: randomUUID(),
      name,
      key: keyOf(name),
      password: await hashPassword(password),
      recovery: digest(plainRecoveryCode(recovery)),
    }

    if (!(await this.store.add(handler))) throw new Sorry('Someone already has that name. Try another one.')

    return this.letIn(handler, recovery)
  }

  private async signIn(m: Extract<Entry, { t: 'signin' }>) {
    const handler = await this.store.find(keyOf(nameOf(m.name)))
    const right = await checkPassword(text(m.password).slice(0, PASSWORD_MAX), handler?.password)

    if (!handler || !right) throw new Sorry('That name and password don’t match.')

    return this.letIn(handler, null)
  }

  private async recover(m: Extract<Entry, { t: 'recover' }>) {
    const password = this.newPassword(m.password)
    const handler = await this.store.find(keyOf(nameOf(m.name)))
    const old = digest(plainRecoveryCode(text(m.recovery)))
    const recovery = newRecoveryCode()

    if (
      !handler ||
      handler.recovery !== old ||
      !(await this.store.replaceSecrets(
        handler.id,
        old,
        await hashPassword(password),
        digest(plainRecoveryCode(recovery)),
      ))
    )
      throw new Sorry('That name and recovery code don’t match.')

    return this.letIn(handler, recovery)
  }

  private newPassword(typed: unknown) {
    const password = text(typed)

    if (password.length < PASSWORD_MIN) throw new Sorry(`Pick a password with at least ${PASSWORD_MIN} characters.`)
    if (password.length > PASSWORD_MAX) throw new Sorry(`Keep your password under ${PASSWORD_MAX} characters.`)

    return password
  }

  private async letIn(handler: Handler, recovery: string | null) {
    const token = newToken()
    const now = Date.now()

    await this.store.addSession({ token: digest(token), handler: handler.id, expires: now + SESSION_MS }, now)

    return { handler, pass: { name: handler.name, token, recovery } }
  }
}
