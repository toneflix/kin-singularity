import { STANDINGS, type FromClient, type LeaderPage, type LeaderView } from '@singularity/shared'
import { useEffect, useRef, useState } from 'react'
import { Face, Sheet, number } from './bits.tsx'
import { Pager } from './finder.tsx'

/** Handlers in order of how well the town thinks of their characters, a page at a time. */
export function LeadersPage({
  board,
  latest,
  send,
  onOpen,
  onClose,
}: {
  board: LeaderPage | null
  /** The newest event, so the page is asked for again when something happens. */
  latest: number
  send: (m: FromClient) => void
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const [page, setPage] = useState(0)
  const top = useRef<HTMLDivElement>(null)

  useEffect(() => send({ t: 'leaders', page }), [send, page, latest])

  const turn = (to: number) => {
    setPage(to)
    top.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <Sheet title="Leaderboard" onClose={onClose}>
      <div className="card" ref={top}>
        {board && (
          <h3>
            {board.yours
              ? `You’re number ${number(board.yours)} of ${number(board.handlers)}`
              : 'You don’t have a place yet'}
          </h3>
        )}
        <p>
          {board && !board.yours && 'You’ll get one once the town knows someone you watch over who’s 13 or older. '}
          Places depend on how well the town thinks of each handler’s characters, on average.
        </p>
      </div>
      {!board ? (
        <p className="dim">One moment…</p>
      ) : (
        <>
          <ol className="list">
            {board.leaders.map((l) => (
              <LeaderRow key={l.place} leader={l} onOpen={onOpen} />
            ))}
          </ol>
          <Pager finder={{ shown: board, turn }} />
        </>
      )}
    </Sheet>
  )
}

function LeaderRow({ leader: l, onOpen }: { leader: LeaderView; onOpen: (id: string) => void }) {
  const others = l.living - 1

  return (
    <li className={`leader ${l.yours ? 'yours' : ''}`} value={l.place}>
      <button type="button" className="person-row" onClick={() => onOpen(l.best.id)}>
        <b>{number(l.place)}</b>
        <Face id={l.best.id} name={l.best.name} />
        <span>
          <strong>{l.name}</strong>
          <span>{STANDINGS.find((s) => s.id === l.standing)!.name}</span>
          <small>
            Watches over {l.best.name}
            {others > 0 && ` and ${others === 1 ? 'one other' : `${number(others)} others`}`}
          </small>
        </span>
      </button>
    </li>
  )
}
