import {
  KINSHIPS,
  agesFit,
  type AskView,
  type FromClient,
  type Kinship,
  type PersonDetail,
  type PersonGlance,
} from '@singularity/shared'
import { useState } from 'react'
import { Button, Face, Sheet } from './bits.tsx'
import { Options } from './create/Options.tsx'
import { Portrait } from './Portrait.tsx'

type Send = (m: FromClient) => void

/** Questions from other handlers, and the ones this handler has asked. */
export function AsksPage({
  asks,
  send,
  onOpen,
  onClose,
}: {
  asks: AskView[]
  send: Send
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const incoming = asks.filter((a) => a.incoming)
  const yours = asks.filter((a) => !a.incoming).reverse()

  return (
    <Sheet title="Questions" onClose={onClose}>
      <p className="dim">
        Nobody ties your characters to someone else’s without asking you first. A question waits for a week.
      </p>
      {!asks.length && (
        <p className="card dim">
          Nothing to answer right now. To ask about someone else’s character, open their page.
        </p>
      )}
      {incoming.length > 0 && <h3 className="head">For you to answer</h3>}
      {incoming.map((a) => (
        <Incoming key={a.id} ask={a} send={send} onOpen={onOpen} />
      ))}
      {yours.length > 0 && <h3 className="head">What you’ve asked</h3>}
      {yours.map((a) => (
        <Outgoing key={a.id} ask={a} send={send} onOpen={onOpen} />
      ))}
    </Sheet>
  )
}

function Pair({ ask, onOpen }: { ask: AskView; onOpen: (id: string) => void }) {
  const { who, with: other, newcomer } = ask

  return (
    <span className="duo">
      {who.id ? (
        <button type="button" className="plain" aria-label={`Open ${who.name}`} onClick={() => onOpen(who.id!)}>
          <Face id={who.id} name={who.name} />
        </button>
      ) : (
        newcomer && (
          <i className="face unborn">
            <Portrait look={newcomer.look} age={who.age} wearing={newcomer.outfit} />
          </i>
        )
      )}
      <button type="button" className="plain" aria-label={`Open ${other.name}`} onClick={() => onOpen(other.id)}>
        <Face id={other.id} name={other.name} />
      </button>
    </span>
  )
}

function Incoming({ ask, send, onOpen }: { ask: AskView; send: Send; onOpen: (id: string) => void }) {
  const { id, who, with: other, word, newcomer } = ask
  const reply = (yes: boolean) => send({ t: 'answer', id, yes })

  return (
    <div className="card ask-card">
      <div className="row">
        <Pair ask={ask} onOpen={onOpen} />
        <h3>
          Can {who.name} be {other.name}’s {word}?
        </h3>
      </div>
      <p className="dim">
        {newcomer
          ? `${who.name} isn’t here yet. ${who.age ? `They’re ${who.age}` : 'They’re a newborn'}, and they’ll move in with ${other.name}, who’ll be the one looking after them.`
          : word === 'friend'
            ? 'If you say yes, they’ll get talking. Whether they stay friends is up to them.'
            : word === 'partner'
              ? 'If you say yes, they’ll be a couple. Whether it lasts is up to them.'
              : 'If you say yes, they’ll find out from an old letter. What they make of it is up to them.'}
      </p>
      <div className="two">
        <Button onClick={() => reply(false)}>No</Button>
        <Button main onClick={() => reply(true)}>
          Yes
        </Button>
      </div>
    </div>
  )
}

function outcome({ state, problem, who, with: other, word, newcomer }: AskView) {
  if (problem) return `${state === 'yes' ? 'They said yes, but it couldn’t happen. ' : ''}${problem}`
  if (state === 'waiting') return 'Waiting for an answer.'
  if (state === 'late') return 'Nobody answered in time.'
  if (state === 'no') return 'They said no. You can ask again in a week.'

  return newcomer ? `They said yes. ${who.name} is here.` : `They said yes. ${who.name} is ${other.name}’s ${word}.`
}

function Outgoing({ ask, send, onOpen }: { ask: AskView; send: Send; onOpen: (id: string) => void }) {
  const { id, who, with: other, word, state, newcomer } = ask

  return (
    <div className="card ask-card">
      <div className="row">
        <Pair ask={ask} onOpen={onOpen} />
        <div>
          <strong>
            {who.name} as {other.name}’s {word}
          </strong>
          <p className="dim">{outcome(ask)}</p>
        </div>
      </div>
      <div className={newcomer && state !== 'waiting' ? 'two' : 'one'}>
        <Button onClick={() => send({ t: 'dismiss', id })}>{state === 'waiting' ? 'Take it back' : 'Clear this'}</Button>
        {newcomer && state !== 'waiting' && (
          <Button main onClick={() => send({ t: 'draft', id })}>
            Change {who.name}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Asks another handler whether one of yours can be family or friends with theirs. */
export function AskForm({
  p,
  mine,
  asks,
  send,
  onAsks,
}: {
  p: PersonDetail
  mine: PersonGlance[]
  asks: AskView[]
  send: Send
  onAsks: () => void
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(mine[0]?.id ?? '')
  const [as, setAs] = useState<Kinship>('friend')

  const you = mine.find((m) => m.id === picked) ?? mine[0]

  if (!you) return null

  const between = asks.find(
    (a) => a.state === 'waiting' && [a.who.id, a.with.id].includes(you.id) && [a.who.id, a.with.id].includes(p.id),
  )
  const kinds = (Object.entries(KINSHIPS) as [Kinship, string][]).filter(([k]) => agesFit(k, you.age, p.age))
  const kind = kinds.some(([k]) => k === as) ? as : kinds[0]![0]

  if (!open)
    return (
      <Button icon="ppl" className="wide" onClick={() => setOpen(true)}>
        Ask if they can be family or friends
      </Button>
    )

  return (
    <div className="card ask-card">
      <h3>Ask about {p.name}</h3>
      {mine.length > 1 && (
        <div className="faces" role="group" aria-label="Which of your characters?">
          {mine.map((m) => (
            <button key={m.id} type="button" aria-pressed={m === you} onClick={() => setPicked(m.id)}>
              <Face id={m.id} name={m.name} size={58} />
              <b>{m.name}</b>
            </button>
          ))}
        </div>
      )}
      {between ? (
        <>
          <p>
            {between.incoming
              ? `${p.name}’s handler has already asked you about ${you.name}.`
              : `You’ve asked about ${you.name} and ${p.name}. Their handler hasn’t answered yet.`}
          </p>
          <Button main className="wide" onClick={onAsks}>
            See your questions
          </Button>
        </>
      ) : (
        <>
          <Options label={`${you.name} would be ${p.name}’s`} value={kind} options={kinds} onPick={setAs} />
          <p className="dim">
            {p.name}’s handler decides, and nothing happens until they do. Romance isn’t on the list, because that’s up
            to {you.name} and {p.name}.
          </p>
          <Button main className="wide" onClick={() => send({ t: 'ask', mine: you.id, theirs: p.id, as: kind })}>
            Ask their handler
          </Button>
        </>
      )}
    </div>
  )
}
