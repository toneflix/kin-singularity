import {
  ADMIN_ROWS,
  PERMISSION_NAMES,
  billingOf,
  endOf,
  type AdminAnswer,
  type AdminAsk,
  type PlanDraft,
  type RoleDraft,
} from '@singularity/shared'
import { createHmac } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Accounts } from '../src/accounts.ts'
import { openAccountStore } from '../src/accountstore.ts'
import { Cashier, TooEarly } from '../src/cashier.ts'
import { readConfig } from '../src/config.ts'
import { Memberships } from '../src/memberships.ts'
import { Office } from '../src/office.ts'
import { Paddle } from '../src/paddle.ts'
import { Plans } from '../src/plans.ts'
import { Roles } from '../src/roles.ts'
import { CLOUD, ME, makeGame } from './fake.ts'

/** Set TEST_DATABASE_URL to an empty database to check Postgres instead of files. */
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? ''
const DAY = 86_400_000
const PADDLE = {
  PADDLE_API_KEY: 'pdl_sdbx_apikey_1',
  PADDLE_CLIENT_TOKEN: 'test_1',
  PADDLE_WEBHOOK_SECRET: 'pdl_ntfset_1',
}

async function open(names = ['Kofi', 'Mina']) {
  const cfg = readConfig({
    DATA_DIR: await mkdtemp(join(tmpdir(), 'singularity-')),
    DATABASE_URL,
    ...CLOUD,
    AI_FULL_MODEL: 'better',
    ...PADDLE,
  })
  const accounts = openAccountStore(cfg)
  const add = (id: string, name: string) =>
    accounts.add({ id, name, key: name.toLowerCase(), email: `${name}@x.test`.toLowerCase(), password: null, recovery: null })

  await accounts.open()
  await add(ME, 'Legacy')
  for (const name of names) await add(name, name)
  await accounts.roles.setRole(ME, 'admin')

  const plans = new Plans(accounts.plans)
  const memberships = new Memberships(plans, accounts.plans)
  const game = makeGame({ ...CLOUD, AI_FULL_MODEL: 'better' }, {}, undefined, memberships)
  const cashier = new Cashier(plans, memberships, accounts.plans, new Paddle(cfg.paddle!))
  const stores = { roles: accounts.roles, plans: accounts.plans }
  const office = new Office({ game, roles: new Roles(accounts.roles), plans, memberships, cashier, stores })

  await plans.open()

  const ask = async <P extends AdminAnswer['page']>(who: string, page: P, m: AdminAsk) => {
    const done = await office.answer(who, m)

    expect(done.answer.page).toBe(page)

    return { ...done, answer: done.answer as Extract<AdminAnswer, { page: P }> }
  }

  return { cfg, accounts, plans, memberships, game, cashier, office, ask }
}

type World = Awaited<ReturnType<typeof open>>

const role = (name: string, permissions: RoleDraft['permissions'] = []): RoleDraft => ({ name, about: '', permissions })

const plan = (some: Partial<PlanDraft> = {}): PlanDraft => ({
  name: 'Street',
  about: '',
  price: 1000,
  currency: 'USD',
  interval: 'month',
  every: 1,
  bulk: [{ cycles: 12, discount: 20, name: '' }],
  perks: { characters: 5, fullMind: true },
  isDefault: false,
  active: true,
  hidden: false,
  highlighted: false,
  sort: 3,
  ...some,
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (!DATABASE_URL) return

  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: DATABASE_URL })

  await db.connect()
  await db.query('truncate handlers, plans, handler_roles cascade')
  await db.end()
})

describe('roles', () => {
  it('starts with the default roles, and only lets admins in', async () => {
    const { office, ask } = await open()
    const { answer } = await ask(ME, 'roles', { do: 'roles' })

    expect(answer.roles.map((r) => [r.slug, r.handlers])).toEqual([
      ['admin', 1],
      ['handler', 2],
      ['manager', 0],
      ['support', 0],
    ])
    expect(await office.allowed(ME)).toEqual(PERMISSION_NAMES)
    expect(await office.allowed('Kofi')).toEqual([])
    await expect(office.answer('Kofi', { do: 'overview' })).rejects.toThrow(/role doesn’t let you/)
    await expect(office.answer(ME, { do: 'toString' } as never)).rejects.toThrow(/role doesn’t let you/)
  })
  it('lets admins make, change and delete roles, but not the built-in ones', async () => {
    const { office, ask } = await open()
    const { answer } = await ask(ME, 'roles', { do: 'saveRole', slug: null, draft: role('Night shift!', ['payments.view']) })

    expect(answer.saved).toBe('night-shift')
    await expect(office.answer(ME, { do: 'saveRole', slug: null, draft: role('night SHIFT') })).rejects.toThrow(/already a role/)
    await office.answer(ME, { do: 'setRole', id: 'Kofi', role: 'night-shift' })
    expect(await office.allowed('Kofi')).toEqual(['payments.view'])
    await office.answer(ME, { do: 'saveRole', slug: 'night-shift', draft: role('Night shift', ['overview.view']) })
    expect(await office.allowed('Kofi')).toEqual(['overview.view'])
    await expect(office.answer(ME, { do: 'removeRole', slug: 'night-shift' })).rejects.toThrow(/still has/)
    await office.answer(ME, { do: 'setRole', id: 'Kofi', role: 'handler' })
    expect((await office.answer(ME, { do: 'removeRole', slug: 'night-shift' })).message).toMatch(/deleted/)
    await expect(office.answer(ME, { do: 'saveRole', slug: 'handler', draft: role('H', ['roles.manage']) })).rejects.toThrow(
      /built in/,
    )
    await expect(office.answer(ME, { do: 'removeRole', slug: 'admin' })).rejects.toThrow(/built in/)
  })
  it('never lets anyone hand out more than they have', async () => {
    const { office, accounts, ask } = await open()

    await office.answer(ME, { do: 'saveRole', slug: null, draft: role('Boss', ['roles.manage', 'handlers.manage']) })
    await accounts.roles.setRole('Kofi', 'boss')

    const no = (m: AdminAsk, why: RegExp) => expect(office.answer('Kofi', m)).rejects.toThrow(why)

    await no({ do: 'saveRole', slug: null, draft: role('Sneaky', ['payments.view']) }, /what you can do yourself/)
    await no({ do: 'saveRole', slug: 'manager', draft: role('Manager') }, /more than you can do/)
    await no({ do: 'setRole', id: 'Mina', role: 'admin' }, /more than yours/)
    await no({ do: 'setRole', id: 'Kofi', role: 'handler' }, /your own account/)
    await no({ do: 'setRole', id: ME, role: 'handler' }, /more than yours/)
    await no({ do: 'suspend', id: ME, on: true }, /more than yours/)
    expect((await ask('Kofi', 'handler', { do: 'handler', id: 'Mina' })).answer.file).toMatchObject({
      roles: [{ slug: 'handler' }, { slug: 'boss' }],
      maySuspend: true,
      plans: [],
    })
  })
})

describe('looking after handlers', () => {
  it('finds them by name or email, a page at a time', async () => {
    const many = Array.from({ length: ADMIN_ROWS + 2 }, (_, i) => `Sam_${String(i).padStart(2, '0')}`)
    const { ask } = await open([...many, 'Ama'])
    const find = async (some: object) =>
      (await ask(ME, 'handlers', { do: 'handlers', search: '', role: '', suspended: false, after: '', ...some })).answer
        .listing
    const first = await find({ search: 'AM_' })
    const second = await find({ search: 'AM_', after: first.next })

    expect([...first.handlers, ...second.handlers].map((h) => h.name)).toEqual(many)
    expect(second.next).toBeNull()
    expect((await find({ search: 'ama@x' })).handlers).toMatchObject([{ name: 'Ama', role: 'handler', suspended: false }])
    expect((await find({ role: 'admin' })).handlers.map((h) => h.name)).toEqual(['Legacy'])
    expect((await find({ search: '%' })).handlers).toEqual([])
  })
  it('keeps suspended handlers out until they’re let back in', async () => {
    const { office, accounts } = await open()
    const door = new Accounts(accounts)
    const answer = async (name: string) =>
      (await door.enter({ t: 'signup', name, email: '', password: 'long enough pass', code: '', adult: true }, name)).answer
    const pass = await answer('Nia')

    if (pass.t !== 'pass') throw new Error('no pass')

    const nia = (await door.resume(pass.pass.token))!
    const signIn = () => door.enter({ t: 'signin', name: 'Nia', password: 'long enough pass' }, 'here')

    expect(await office.answer(ME, { do: 'suspend', id: nia.id, on: true })).toMatchObject({ dismiss: nia.id })
    expect(await door.resume(pass.pass.token)).toBeNull()
    await expect(signIn()).rejects.toThrow(/suspended/)
    await office.answer(ME, { do: 'suspend', id: nia.id, on: false })
    expect((await signIn()).answer.t).toBe('pass')
  })
})

describe('plans', () => {
  it('works out longer periods and discounts', () => {
    const [monthly, yearly] = billingOf(plan())

    expect(monthly).toEqual({ cycles: 1, discount: 0, label: 'Monthly', price: 1000, saved: 0 })
    expect(yearly).toEqual({ cycles: 12, discount: 20, label: 'Yearly', price: 9600, saved: 2400 })
    expect(new Date(endOf(plan(), Date.UTC(2027, 0, 31))).toISOString()).toMatch(/^2027-02-28/)
    expect(new Date(endOf(plan(), Date.UTC(2027, 0, 31), 12)).toISOString()).toMatch(/^2028-01-31/)
  })
  it('starts with the default plans, and keeps exactly one default and one highlighted', async () => {
    const { office, plans, ask } = await open()

    expect(plans.all.map((p) => p.id)).toEqual(['free', 'household', 'family'])

    const { answer } = await ask(ME, 'plans', { do: 'savePlan', id: null, draft: plan({ highlighted: true }) })

    expect(answer.saved).toBe('street')
    expect(answer.plans.filter((p) => p.highlighted).map((p) => p.id)).toEqual(['street'])
    await office.answer(ME, {
      do: 'savePlan',
      id: null,
      draft: plan({ name: 'Starter', price: 0, bulk: [], isDefault: true }),
    })
    expect(plans.all.filter((p) => p.isDefault).map((p) => p.id)).toEqual(['starter'])
    await plans.open()
    expect(plans.all).toHaveLength(5)
  })
  it('refuses plans that can’t be sold', async () => {
    const { office } = await open()
    const no = (some: object, why: RegExp, id: string | null = null) =>
      expect(office.answer(ME, { do: 'savePlan', id, draft: plan(some) })).rejects.toThrow(why)

    await no({ name: ' ' }, /name/)
    await no({ price: 10.5 }, /price/)
    await no({ price: 50 }, /least/)
    await no({ price: 0 }, /Set a price/)
    await no({ currency: 'NGN' }, /currency/)
    await no({ bulk: [{ cycles: 24, discount: 0, name: '' }] }, /up to a year/)
    await no({ bulk: [3, 3].map((cycles) => ({ cycles, discount: 5, name: '' })) }, /same length/)
    await no({ bulk: [{ cycles: 3, discount: 95, name: '' }] }, /discount/)
    await no({ name: 'Free', price: 0 }, /default one instead/, 'free')
    await expect(office.answer(ME, { do: 'removePlan', id: 'free' })).rejects.toThrow(/can’t be deleted/)
  })
  it('deletes a plan nobody has had, and only stops offering the others', async () => {
    const { office, plans } = await open()

    await office.answer(ME, { do: 'give', id: 'Kofi', plan: 'family', cycles: 1 })
    expect((await office.answer(ME, { do: 'removePlan', id: 'household' })).message).toMatch(/is deleted/)
    expect((await office.answer(ME, { do: 'removePlan', id: 'family' })).message).toMatch(/no longer on offer/)
    expect(plans.offered.map((p) => p.id)).toEqual(['free'])
    expect(plans.find('family')).toMatchObject({ active: false })
  })
  it('decides how many characters a handler can have, and which mind they think with', async () => {
    const { office, memberships, game } = await open()
    const { ada, tomas } = game.w.people
    const minds = () => [ada!, tomas!].map((p) => game.mindOf(p))

    game.greet('Kofi')
    game.claim('Kofi', 'ada')
    expect(() => game.claim('Kofi', 'tomas')).toThrow(/lets you watch over 1 character at once/)
    expect(minds()).toEqual(['basic', 'basic'])
    await office.answer(ME, { do: 'give', id: 'Kofi', plan: 'household', cycles: 2 })
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'given', ending: true })
    game.claim('Kofi', 'tomas')
    expect(minds()).toEqual(['full', 'full'])
    await office.answer(ME, { do: 'savePlan', id: 'household', draft: plan({ perks: { characters: 1, fullMind: true } }) })
    expect(minds().sort()).toEqual(['basic', 'full'])

    const over = Date.now() + 70 * DAY

    vi.spyOn(Date, 'now').mockReturnValue(over)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'free' }, from: 'default' })
    expect(minds()).toEqual(['basic', 'basic'])
  })
})

/** Stands in for Paddle's API, and signs messages the way Paddle does. */
function fakePaddle({ cashier }: World) {
  const asked: { method: string; path: string; body: any }[] = []
  let started = 0
  const stamp = (at: number) => new Date(at).toISOString()

  const subscription = (some: object = {}) => ({
    id: 'sub_1',
    customer_id: 'ctm_1',
    status: 'active',
    canceled_at: null,
    updated_at: stamp(Date.now()),
    current_billing_period: { ends_at: stamp(Date.now() + 30 * DAY) },
    scheduled_change: null,
    items: [{ quantity: 1, price: { unit_price: { amount: '800', currency_code: 'USD' }, billing_cycle: { interval: 'month', frequency: 1 } } }],
    custom_data: { game: 'kin-singularity' },
    ...some,
  })

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname
    const body = JSON.parse(String(init?.body))

    asked.push({ method: init!.method!, path, body })

    const data = path.endsWith('/preview')
      ? { immediate_transaction: { details: { totals: { grand_total: '1234' } } } }
      : path === '/transactions'
        ? { id: `txn_${++started}` }
        : path.endsWith('/portal-sessions')
          ? { urls: { general: { overview: 'https://portal.test/' } } }
          : subscription({
              updated_at: stamp(Date.now() + 1),
              ...(path.endsWith('/cancel') ? { scheduled_change: { action: 'cancel' } } : {}),
            })

    return new Response(JSON.stringify({ data }), { status: 200 })
  })

  const tell = (event_type: string, data: object, secret = PADDLE.PADDLE_WEBHOOK_SECRET) => {
    const body = JSON.stringify({ event_type, data })
    const ts = Math.floor(Date.now() / 1000)
    const h1 = createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')

    return cashier.hear(`ts=${ts};h1=${h1}`, body)
  }

  const paid = (id: string, some: object = {}) => ({
    id,
    subscription_id: 'sub_1',
    currency_code: 'USD',
    updated_at: stamp(Date.now()),
    details: { totals: { grand_total: '960' } },
    custom_data: { game: 'kin-singularity' },
    ...some,
  })

  /** Buys Household for Kofi, all the way through. */
  const buy = async () => {
    const id = await cashier.buy('Kofi', 'household', 1)

    await tell('subscription.created', { ...subscription(), transaction_id: id })
    await tell('transaction.completed', paid(id))

    return id
  }

  return { asked, tell, subscription, paid, buy, stamp }
}

describe('paying', () => {
  it('starts a checkout at our price, with the discount for paying a year at once', async () => {
    const world = await open()
    const { asked } = fakePaddle(world)

    expect(await world.cashier.buy('Kofi', 'household', 12)).toBe('txn_1')
    expect(asked[0]).toMatchObject({
      path: '/transactions',
      body: {
        items: [
          { quantity: 1, price: { unit_price: { amount: '7680', currency_code: 'USD' }, billing_cycle: { interval: 'year', frequency: 1 } } },
        ],
      },
    })
    await expect(world.cashier.buy('Kofi', 'household', 5)).rejects.toThrow(/on offer/)
    await expect(world.cashier.buy('Kofi', 'free', 1)).rejects.toThrow(/on offer/)
    expect(world.memberships.of('Kofi').from).toBe('default')
  })
  it('puts someone on a plan once Paddle says so, and records what they paid', async () => {
    const world = await open()
    const { buy, tell, paid } = fakePaddle(world)
    const id = await buy()

    expect(world.memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'paid', ending: false })
    await expect(world.cashier.buy('Kofi', 'family', 1)).rejects.toThrow(/already paying/)
    await expect(world.office.answer(ME, { do: 'give', id: 'Kofi', plan: 'family', cycles: 1 })).rejects.toThrow(/paying/)

    await tell('transaction.completed', paid('txn_renewal'))
    await tell('transaction.completed', paid('txn_renewal'))

    const { payments } = (await world.ask(ME, 'payments', { do: 'payments', after: '' })).answer
    const { overview } = (await world.ask(ME, 'overview', { do: 'overview' })).answer

    expect(payments.map((p) => [p.handler, p.plan, p.amount, p.state])).toEqual(
      Array(2).fill(['Kofi', 'Household', 960, 'paid']),
    )
    expect(overview).toMatchObject({
      handlers: { total: 3 },
      income: [{ amount: 1920, currency: 'USD' }],
      plans: [{ name: 'Household', paid: 1, given: 0 }, { name: 'Family' }],
      checkout: 'sandbox',
    })

    await tell('adjustment.updated', { action: 'refund', status: 'approved', type: 'full', transaction_id: id })
    await tell('transaction.completed', paid(id))
    expect(await world.accounts.plans.income(0)).toEqual([{ amount: 960, currency: 'USD' }])
  })
  it('only believes Paddle, and only about what we sold', async () => {
    const world = await open()
    const { tell, subscription, cashier } = { ...fakePaddle(world), ...world }

    vi.spyOn(console, 'error').mockImplementation(() => {})

    const id = await cashier.buy('Kofi', 'family', 1)
    const started = { ...subscription(), transaction_id: id }

    await expect(tell('subscription.created', started, 'wrong')).rejects.toThrow(/didn’t come from Paddle/)
    await expect(cashier.hear('ts=1;h1=00', '{}')).rejects.toThrow(/didn’t come/)
    expect(await tell('subscription.created', started)).toBeNull()
    expect(world.memberships.of('Kofi').from).toBe('default')
    await expect(tell('subscription.updated', subscription({ id: 'sub_9' }))).rejects.toThrow(TooEarly)
    expect(await tell('subscription.updated', subscription({ id: 'sub_9', custom_data: null }))).toBeNull()
  })
  it('ignores news that arrives late, and ends the plan when Paddle does', async () => {
    const world = await open()
    const { buy, tell, subscription, stamp } = fakePaddle(world)

    await buy()
    await tell('subscription.updated', subscription({ status: 'canceled', canceled_at: stamp(0), updated_at: stamp(1000) }))
    expect(world.memberships.of('Kofi').from).toBe('paid')

    const now = Date.now()

    await tell('subscription.canceled', subscription({ status: 'canceled', canceled_at: stamp(now - 1), updated_at: stamp(now + 5) }))
    expect(world.memberships.of('Kofi').from).toBe('default')
    expect(await world.cashier.buy('Kofi', 'family', 1)).toBe('txn_2')
  })
  it('gives someone three days when a payment fails', async () => {
    const world = await open()
    const { buy, tell, subscription, stamp } = fakePaddle(world)

    await buy()

    const now = Date.now()
    const late = (at: number) => subscription({ status: 'past_due', updated_at: stamp(at) })

    await tell('subscription.past_due', late(now + 10))
    await tell('subscription.updated', late(now + DAY))
    expect(world.memberships.of('Kofi')).toMatchObject({ from: 'paid', late: true })
    await expect(world.cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/Update your card/)
    vi.spyOn(Date, 'now').mockReturnValue(now + 3 * DAY + 20)
    expect(world.memberships.of('Kofi').from).toBe('default')
  })
  it('says what switching costs first, then switches, cancels and carries on', async () => {
    const world = await open()
    const { asked, buy } = fakePaddle(world)
    const { cashier, memberships } = world

    await expect(cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/aren’t paying/)
    await buy()
    await expect(cashier.quote('Kofi', 'household', 1)).rejects.toThrow(/what you have now/)
    expect(await cashier.quote('Kofi', 'family', 12)).toEqual({ plan: 'family', cycles: 12, due: 1234, currency: 'USD' })
    expect(memberships.of('Kofi').plan.id).toBe('household')
    await cashier.switch('Kofi', 'family', 12)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'family' }, cycles: 12 })
    expect(asked.at(-1)).toMatchObject({ method: 'PATCH', body: { on_payment_failure: 'prevent_change' } })
    await cashier.renew('Kofi', false)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'family' }, ending: true })
    await expect(cashier.switch('Kofi', 'household', 1)).rejects.toThrow(/Keep it first/)
    await cashier.renew('Kofi', true)
    expect(memberships.of('Kofi').ending).toBe(false)
    expect(await cashier.receipts('Kofi')).toBe('https://portal.test/')
  })
  it('remembers roles, plans and payments after a restart', async () => {
    const world = await open()

    await fakePaddle(world).buy()
    await world.accounts.close()

    const again = openAccountStore(world.cfg)
    const plans = new Plans(again.plans)
    const memberships = new Memberships(plans, again.plans)

    await again.open()
    await plans.open()
    await memberships.tidy(['Kofi'])
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'paid' })
    expect((await again.roles.handler(ME))!.role).toBe('admin')
    await again.close()
  })
})
