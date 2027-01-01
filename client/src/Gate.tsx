import { HANDLER_NAME_MAX, HANDLER_NAME_MIN, PASSWORD_MAX, PASSWORD_MIN, type Pass } from '@singularity/shared'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from './bits.tsx'
import { enter } from './enter.ts'
import { socketAddress, type Settings } from './settings.ts'

type Way = 'signin' | 'signup' | 'recover'

const WAYS = {
  signin: { title: 'Sign in', go: 'Step inside' },
  signup: { title: 'Create an account', go: 'Create my account' },
  recover: { title: 'Get back in', go: 'Set my new password' },
} as const satisfies Record<Way, unknown>

/** The night view of the city that everything before the game sits on. */
function Night({ children }: { children: ReactNode }) {
  return (
    <main className="gate">
      <img src="/art/saltmere-night.webp" alt="" />
      <div className="gate-box">
        <h1>Singularity Never</h1>
        <p className="tagline">An alternate life. They live it. You watch over them.</p>
        {children}
      </div>
    </main>
  )
}

export function Waiting({ lost, onLeave }: { lost: boolean; onLeave: () => void }) {
  return (
    <Night>
      <div className="card">
        <p>{lost ? 'We can’t reach this world right now. We’ll keep trying.' : 'Opening the gates…'}</p>
        {lost && <Button onClick={onLeave}>Try another world</Button>}
      </div>
    </Night>
  )
}

/** Where handlers sign up, sign in, or find their way back. */
export function Gate({
  problem = '',
  settings,
  change,
}: {
  problem?: string
  settings: Settings
  change: (s: Partial<Settings>) => void
}) {
  const [way, setWay] = useState<Way>('signin')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [adult, setAdult] = useState(false)
  const [server, setServer] = useState(settings.server)
  const [wrong, setWrong] = useState(problem)
  const [busy, setBusy] = useState(false)
  const [pass, setPass] = useState<Pass | null>(null)

  const stepIn = ({ token }: Pass) => change({ server: server.trim(), token })

  const turn = (to: Way) => {
    setWay(to)
    setWrong('')
    setPassword('')
    setCode('')
  }

  const go = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setWrong('')

    try {
      const entered = await enter(
        server.trim(),
        way === 'signup'
          ? { t: way, name, password, code, adult }
          : way === 'recover'
            ? { t: way, name, password, recovery: code }
            : { t: way, name, password },
      )

      if (entered.recovery) setPass(entered)
      else stepIn(entered)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (pass)
    return (
      <Night>
        <Recovery pass={pass} onDone={() => stepIn(pass)} />
      </Night>
    )

  return (
    <Night>
      <form className="card" onSubmit={go}>
        <h2>{WAYS[way].title}</h2>
        <label htmlFor="name">Your handler name</label>
        <input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={way === 'signup' ? HANDLER_NAME_MIN : undefined}
          maxLength={HANDLER_NAME_MAX}
          autoComplete="username"
          autoCapitalize="none"
          required
          autoFocus
        />
        {way === 'recover' && (
          <>
            <label htmlFor="code">Your recovery code</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="ABCD-EFGH-JKMN-PQRS-TVWX"
              autoComplete="off"
              autoCapitalize="characters"
              required
            />
          </>
        )}
        <label htmlFor="password">{way === 'recover' ? 'Your new password' : 'Your password'}</label>
        <input
          key={way}
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={way === 'signin' ? undefined : PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          autoComplete={way === 'signin' ? 'current-password' : 'new-password'}
          aria-describedby={way === 'signin' ? undefined : 'password-help'}
          required
        />
        {way !== 'signin' && (
          <small id="password-help">At least {PASSWORD_MIN} characters. A few words together work well.</small>
        )}
        {way === 'signup' && (
          <>
            <label htmlFor="code">Access code</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              aria-describedby="code-help"
            />
            <small id="code-help">Whoever runs this world can give you one. Leave it empty if they haven’t.</small>
            <label className="check">
              <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required />
              I’m 18 or older
            </label>
          </>
        )}
        <details open={!socketAddress('')}>
          <summary>Got an address for another world?</summary>
          <label className="sr" htmlFor="server">
            World address
          </label>
          <input
            id="server"
            value={server}
            onChange={(e) => setServer(e.target.value)}
            placeholder="play.example.com"
            autoCapitalize="none"
            autoComplete="off"
          />
        </details>
        {wrong && (
          <p className="problem" role="alert">
            {wrong}
          </p>
        )}
        <Button main type="submit" className="wide" disabled={busy}>
          {busy ? 'One moment…' : WAYS[way].go}
        </Button>
        <div className="ways">
          {way === 'signin' ? (
            <>
              <Button onClick={() => turn('signup')}>Create an account</Button>
              <button type="button" className="link" onClick={() => turn('recover')}>
                I’ve forgotten my password
              </button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => turn('signin')}>
              I already have an account
            </button>
          )}
        </div>
      </form>
    </Night>
  )
}

/** Shows a recovery code the only time anyone will ever see it. */
function Recovery({ pass, onDone }: { pass: Pass; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard?.writeText(pass.recovery!).then(
      () => setCopied(true),
      () => {},
    )

  return (
    <div className="card">
      <h2>Keep this safe, {pass.name}</h2>
      <p>
        This recovery code is the only way back in if you forget your password. We can’t show it to you again, so write
        it down or save it somewhere private.
      </p>
      <p className="recovery">{pass.recovery}</p>
      <Button onClick={copy}>{copied ? 'Copied' : 'Copy the code'}</Button>
      <Button main className="wide" onClick={onDone}>
        I’ve saved it, let me in
      </Button>
    </div>
  )
}
