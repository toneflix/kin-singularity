import { CONTENT, CONTENT_TOPICS, ContentFilter, type ContentSettings, type ContentTopic } from '@singularity/shared'
import { useState } from 'react'
import { Sheet } from './bits.tsx'
import { Options } from './create/Options.tsx'
import { Seen, Told } from './Told.tsx'

/** A moment for each topic, to show what a choice does. */
const MOMENTS: Record<ContentTopic, { title: string; text: string }> = {
  violence: {
    title: 'Tomas gets into a fight',
    text: 'It started over a spilled pint. Tomas punches him twice and gets a black eye back. There’s blood all down his shirt.',
  },
  swearing: {
    title: 'Nia snaps at Raj',
    text: '“I’ve had enough of your crap. That’s bullshit, and you know it.”',
  },
  slurs: { title: 'A stranger shouts at Joss', text: '“Out of my way, bilger.”' },
  harm: {
    title: 'Mei tells Iris the truth',
    text: 'They’d been sitting there for an hour. “I used to hurt myself when it got bad.” Iris didn’t let go of her hand.',
  },
}

export function ContentPage({
  content,
  pick,
  onClose,
}: {
  content: ContentSettings
  pick: (content: ContentSettings) => void
  onClose: () => void
}) {
  const [topic, setTopic] = useState<ContentTopic>('violence')
  const { title, text } = MOMENTS[topic]

  return (
    <Sheet title="What you see" onClose={onClose}>
      <div className="card moment" aria-live="polite">
        <small>For example, you’d see</small>
        <strong>{title}</strong>
        <p>
          <Seen value={new ContentFilter(content)}>
            <Told text={text} />
          </Seen>
        </p>
      </div>
      {CONTENT_TOPICS.map((t) => (
        <Options
          key={t}
          label={CONTENT[t].name}
          value={content[t]}
          options={Object.entries(CONTENT[t].levels)}
          onPick={(level) => (setTopic(t), pick({ ...content, [t]: level }))}
        />
      ))}
      <div className="card">
        <h3>This only changes what you see</h3>
        <p>Life goes on the same way for everyone. You’ll still know what happened, just not the details.</p>
      </div>
      <p className="dim small">
        It follows your account to every device. It works by spotting words, so now and then something may slip through.
        PERSONALITY.MD always opens in full when you edit it.
      </p>
      <p className="dim small">
        Some things don’t belong in the game at any setting: sexual content with anyone under 18, slurs about real
        people, and abuse aimed at other players.
      </p>
    </Sheet>
  )
}
