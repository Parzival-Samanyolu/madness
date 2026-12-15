import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmt, usd } from '../api'
import { TopBar } from '../components/AppShell'
import { SERIES } from './Usage'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WORDS_PER_TOKEN = 0.75
// Word counts of well-known books, for the fun comparisons.
const BOOKS = [
  { name: 'The Great Gatsby', words: 47094 },
  { name: "Harry Potter and the Philosopher's Stone", words: 76944 },
  { name: 'The Hobbit', words: 95356 },
  { name: 'Moby-Dick', words: 206052 },
  { name: 'The Lord of the Rings (all three)', words: 481103 },
  { name: 'War and Peace', words: 587287 },
]

const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`
const round1 = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)
const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' })
const duration = (minutes) => minutes < 60 ? plural(Math.max(1, Math.round(minutes)), 'minute')
  : minutes < 60 * 48 ? plural(round1(minutes / 60), 'hour') : plural(round1(minutes / 60 / 24), 'day')

function bookFact(words, who) {
  if (words < 500) return null
  const fit = [...BOOKS].reverse().find((b) => words >= b.words)
  if (fit) return `${who} about ${round1(words / fit.words)}× ${fit.name}.`
  return `${who} ${Math.round((words / BOOKS[0].words) * 100)}% of The Great Gatsby.`
}

function funFacts(s) {
  const t = s.totals
  const synapseWords = t.completion_tokens * WORDS_PER_TOKEN
  const yourWords = t.your_chars / 5.5
  const facts = [
    bookFact(synapseWords, 'Synapse has written you'),
    yourWords > 200 && bookFact(yourWords, "You've typed"),
    synapseWords > 300 && `Reading everything Synapse wrote you would take about ${duration(synapseWords / 238)}.`,
    yourWords > 100 && `You've spent about ${duration(yourWords / 40)} typing to Synapse (at 40 words a minute).`,
    synapseWords > 300 && `That's about ${plural(Math.max(1, Math.round(synapseWords / 500)), 'printed page')} of answers.`,
    t.your_chars > 0 && t.answer_chars > 0 &&
      `For every word you write, Synapse writes back about ${round1(t.answer_chars / t.your_chars)}.`,
    t.prompt_tokens + t.completion_tokens > 1000 &&
      `If every token were a step, you'd have walked ${fmt(round1(((t.prompt_tokens + t.completion_tokens) * 0.75) / 1000))} km.`,
    t.cached_tokens > 0 && `${fmt(t.cached_tokens)} tokens came from cache, the cheap way. Long chats pay off.`,
    s.longest_chat && s.longest_chat.messages >= 6 &&
      `Your longest chat, "${s.longest_chat.title}", has ${fmt(s.longest_chat.messages)} messages.`,
    s.best_day && `Your biggest day was ${new Date(s.best_day.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}: ${fmt(s.best_day.tokens)} tokens.`,
  ]
  return facts.filter(Boolean)
}

function badges(s) {
  const total = s.hours.reduce((a, b) => a + b, 0)
  if (!total) return []
  const share = (from, to) => s.hours.slice(from, to).reduce((a, b) => a + b, 0) / total
  const out = []
  if (share(0, 5) >= 0.25) out.push({ emoji: '🦉', name: 'Night owl', why: 'A quarter of your requests come after midnight' })
  if (share(5, 9) >= 0.25) out.push({ emoji: '🐦', name: 'Early bird', why: 'You often start before 9 in the morning' })
  if (share(9, 18) >= 0.7) out.push({ emoji: '💼', name: '9-to-5', why: 'Most of your use is in working hours' })
  if (share(18, 24) >= 0.5) out.push({ emoji: '🌙', name: 'Evening thinker', why: 'Half your use is after 6 pm' })
  const weekend = (s.weekdays[5] + s.weekdays[6]) / total
  if (weekend >= 0.4) out.push({ emoji: '🏖️', name: 'Weekend warrior', why: `${Math.round(weekend * 100)}% of your use is on weekends` })
  if (s.longest_streak >= 7) out.push({ emoji: '🔥', name: 'On fire', why: `A ${s.longest_streak}-day streak` })
  if (s.totals.api_tokens > s.totals.web_tokens) out.push({ emoji: '🛠️', name: 'Builder', why: 'You use the API more than the website' })
  if (s.totals.answer_chars > 0 && s.totals.your_chars / Math.max(1, s.totals.messages_sent) > 1500)
    out.push({ emoji: '📜', name: 'Essayist', why: 'Your messages are long' })
  return out
}

function Tile({ label, value, sub }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-ink-2">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-3">{sub}</div>}
    </div>
  )
}

// GitHub-style calendar: one column per week, accent shades by tokens that day.
function Heatmap({ days }) {
  const [hover, setHover] = useState(null)
  const scroller = useRef(null)
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth }, []) // show today first on phones
  const max = Math.max(1, ...days.map((d) => d.tokens))
  const lead = (new Date(days[0].date + 'T00:00').getDay() + 6) % 7 // Monday = 0
  const cells = [...Array(lead).fill(null), ...days]
  const weeks = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  const level = (v) => (v <= 0 ? 0 : Math.min(4, 1 + Math.floor((Math.sqrt(v / max)) * 3.999)))
  const OPACITY = [0, 0.3, 0.5, 0.75, 1]
  const C = 11, G = 3
  return (
    <div>
      <div className="overflow-x-auto" ref={scroller}>
        <svg width={weeks.length * (C + G) + 28} height={7 * (C + G) + 4} role="img" aria-label="Tokens per day for the last year">
          {[0, 2, 4].map((d) => <text key={d} x={0} y={d * (C + G) + C} fontSize="9" fill="var(--c-ink-3)">{WEEKDAYS[d]}</text>)}
          {weeks.map((w, x) => w.map((d, y) => d && (
            <rect key={d.date} x={28 + x * (C + G)} y={y * (C + G)} width={C} height={C} rx={2.5}
                  fill={level(d.tokens) ? 'var(--c-accent)' : 'var(--c-raised)'} opacity={level(d.tokens) ? OPACITY[level(d.tokens)] : 1}
                  stroke={hover === d ? 'var(--c-ink)' : 'none'}
                  onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}>
              <title>{`${d.date}: ${fmt(d.tokens)} tokens`}</title>
            </rect>
          )))}
        </svg>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-ink-3">
        <span>{hover ? `${new Date(hover.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${fmt(hover.tokens)} tokens` : 'Hover a day to see its tokens'}</span>
        <span className="flex items-center gap-1">Less
          {OPACITY.map((o, i) => <span key={i} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i ? 'var(--c-accent)' : 'var(--c-raised)', opacity: i ? o : 1 }} />)}
          More</span>
      </div>
    </div>
  )
}

// Simple one-series bars (hour of day, weekday). Hover shows the count.
function Bars({ values, labels, every = 1, highlight }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...values)
  return (
    <div>
      <div className="flex h-28 items-end gap-[2px]">
        {values.map((v, i) => (
          <div key={i} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
               title={`${labels[i]}: ${plural(v, 'request')}`}>
            <div className="w-full rounded-t" style={{ height: `${Math.max(v ? 3 : 0, (v / max) * 100)}%`,
              background: 'var(--c-accent)', opacity: hover === null ? (i === highlight ? 1 : 0.6) : hover === i ? 1 : 0.4 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] text-ink-3">
        {labels.map((l, i) => <div key={i} className="flex-1 whitespace-nowrap text-center">{i % every === 0 ? l : ''}</div>)}
      </div>
      <div className="mt-1 h-4 text-xs text-ink-2">{hover !== null && `${labels[hover]}: ${plural(values[hover], 'request')}`}</div>
    </div>
  )
}

export default function Stats() {
  const [s, setS] = useState(null)
  const [err, setErr] = useState('')
  const [factIdx, setFactIdx] = useState(0)
  useEffect(() => {
    api(`/api/stats?tz=${-new Date().getTimezoneOffset()}`).then(setS).catch((e) => setErr(e.message || 'Could not load stats'))
  }, [])
  const facts = useMemo(() => (s ? funFacts(s) : []), [s])
  const myBadges = useMemo(() => (s ? badges(s) : []), [s])

  if (err) return (<><TopBar title="Stats" /><p className="p-6 text-sm text-ink-2">{err}</p></>)
  if (!s) return (<><TopBar title="Stats" /><p className="p-6 text-sm text-ink-3">Loading…</p></>)

  const t = s.totals
  const total = t.prompt_tokens + t.completion_tokens
  const favHour = s.hours.indexOf(Math.max(...s.hours))
  const favDay = s.weekdays.indexOf(Math.max(...s.weekdays))
  const webShare = total ? t.web_tokens / total : 0
  const modelMax = Math.max(1, ...s.models.map((m) => m.tokens))

  if (!t.requests && !t.chats) return (
    <>
      <TopBar title="Stats" />
      <div className="mx-auto max-w-md px-6 py-16 text-center">
        <div className="text-4xl">📊</div>
        <h2 className="mt-3 text-lg font-semibold">No stats yet</h2>
        <p className="mt-1 text-sm text-ink-2">Start a chat and your streaks, habits and fun facts will show up here.</p>
        <Link to="/chat" className="btn btn-primary mt-5 inline-flex">New chat</Link>
      </div>
    </>
  )

  return (
    <>
    <TopBar title="Stats" />
    <div className="flex-1 overflow-y-auto"><div className="mx-auto max-w-4xl space-y-4 px-4 pt-4 pb-10">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Tile label="Current streak" value={<>{s.current_streak ? '🔥 ' : ''}{plural(s.current_streak, 'day')}</>}
              sub={s.current_streak ? 'Keep it going' : 'Chat today to start one'} />
        <Tile label="Longest streak" value={plural(s.longest_streak, 'day')} sub={`${plural(s.days_active, 'active day')}`} />
        <Tile label="Tokens" value={fmt(total)} sub={`${fmt(t.requests)} requests · ${usd(t.cost_usd)} of use`} />
        <Tile label="Chats" value={fmt(t.chats)} sub={`${fmt(t.messages_sent)} messages from you`} />
      </div>

      {facts.length > 0 && (
        <div className="card flex items-start gap-3 p-5">
          <div className="text-2xl" aria-hidden="true">✨</div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-ink-3">Fun fact {factIdx % facts.length + 1} of {facts.length}</div>
            <p className="mt-1 text-base" aria-live="polite">{facts[factIdx % facts.length]}</p>
          </div>
          {facts.length > 1 && <button className="btn btn-ghost shrink-0" onClick={() => setFactIdx(factIdx + 1)}>Another one</button>}
        </div>
      )}

      <div className="card p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Your year</h2>
          {s.first_seen && <span className="text-xs text-ink-3">With Synapse since {new Date(s.first_seen + 'T00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</span>}
        </div>
        <Heatmap days={s.heatmap} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-semibold">When you chat</h2>
          <p className="mb-3 text-xs text-ink-3">Requests by hour of day · you're busiest around {hourLabel(favHour)}</p>
          <Bars values={s.hours} labels={s.hours.map((_, h) => hourLabel(h))} every={6} highlight={favHour} />
        </div>
        <div className="card p-5">
          <h2 className="font-semibold">Busiest days</h2>
          <p className="mb-3 text-xs text-ink-3">Requests by weekday · {['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][favDay]} are your day</p>
          <Bars values={s.weekdays} labels={WEEKDAYS} highlight={favDay} />
        </div>
      </div>

      {myBadges.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-3 font-semibold">Badges</h2>
          <div className="flex flex-wrap gap-2">
            {myBadges.map((b) => (
              <div key={b.name} className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm" title={b.why}>
                <span aria-hidden="true">{b.emoji}</span><span>{b.name}</span><span className="hidden text-xs text-ink-3 sm:inline">· {b.why}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-3 font-semibold">Model by model</h2>
          <div className="space-y-3">
            {s.models.map((m) => (
              <div key={m.model}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">{m.model}</span>
                  <span className="shrink-0 text-xs text-ink-2">{fmt(m.tokens)} tokens · {plural(m.requests, 'request')}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-raised">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${(m.tokens / modelMax) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-3">Backup models answer when the main server is offline.</p>
        </div>
        <div className="card p-5">
          <h2 className="mb-3 font-semibold">Records</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Biggest day</dt>
              <dd className="text-right">{s.best_day ? `${fmt(s.best_day.tokens)} tokens · ${s.best_day.date}` : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Longest chat</dt>
              <dd className="min-w-0 truncate text-right">{s.longest_chat
                ? <Link className="underline" to={`/chat/${s.longest_chat.id}`}>{s.longest_chat.title}</Link> : '—'}
                {s.longest_chat && <span className="text-ink-3"> · {s.longest_chat.messages}</span>}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Average message</dt>
              <dd>{t.messages_sent ? plural(Math.round(t.your_chars / t.messages_sent / 5.5), 'word') : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Average answer</dt>
              <dd>{t.answers ? plural(Math.round(t.answer_chars / t.answers / 5.5), 'word') : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-2">Written by Synapse</dt>
              <dd>{fmt(t.completion_tokens)} tokens</dd></div>
          </dl>
          <div className="mt-4">
            <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
              {webShare > 0 && <div style={{ width: `${webShare * 100}%`, background: SERIES[0].color }} />}
              {webShare < 1 && <div style={{ width: `${(1 - webShare) * 100}%`, background: SERIES[1].color }} />}
            </div>
            <div className="mt-1.5 flex justify-between text-xs text-ink-2">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: SERIES[0].color }} />{SERIES[0].label} {Math.round(webShare * 100)}%</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: SERIES[1].color }} />{SERIES[1].label} {Math.round((1 - webShare) * 100)}%</span>
            </div>
          </div>
        </div>
      </div>
    </div></div>
    </>
  )
}
