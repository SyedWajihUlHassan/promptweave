import { useEffect, useState } from 'react'

function money(n: number): string {
  if (!n) return '$0.00'
  if (n < 0.01) return '<$0.01'
  return '$' + n.toFixed(n < 1 ? 3 : 2)
}

function num(n: number): string {
  return n.toLocaleString()
}

const TYPE_LABEL: Record<string, string> = {
  chat: '💬 Chat',
  image: '🎨 Image',
  tts: '🔊 Speech',
  stt: '🎤 Transcribe'
}

export default function Usage(): JSX.Element {
  const [data, setData] = useState<UsageSummary | null>(null)
  const [loading, setLoading] = useState(true)

  async function load(): Promise<void> {
    setLoading(true)
    const res = await window.byok.usageSummary()
    setData(res)
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [])

  async function clear(): Promise<void> {
    if (!confirm('Clear all locally recorded usage stats? This cannot be undone.')) return
    await window.byok.clearUsage()
    await load()
  }

  if (loading || !data) {
    return (
      <div className="usage-screen">
        <div className="spinner" />
      </div>
    )
  }

  const maxDaily = Math.max(0.0001, ...data.daily.map((d) => d.cost))
  const empty = data.all.events === 0

  return (
    <div className="usage-screen">
      <div className="usage-head">
        <h2>Usage &amp; cost</h2>
        <button className="ghost bordered" onClick={() => void load()}>
          ↻ Refresh
        </button>
      </div>

      <div className="usage-banner">
        Tracks only what you run <strong>through Promptweave</strong>. Token counts are exact (from
        the API); costs are <strong>rough estimates</strong> from a built-in price list and may lag
        current pricing. Your real bill is at platform.openai.com/usage.
      </div>

      {empty ? (
        <div className="empty-hint big">
          No usage recorded yet. Send a chat, generate an image, or use speech — it'll show up here.
        </div>
      ) : (
        <>
          <div className="usage-cards">
            <StatCard label="Today" agg={data.today} />
            <StatCard label="This month" agg={data.month} />
            <StatCard label="All time" agg={data.all} highlight />
          </div>

          <div className="usage-section">
            <h3>Estimated cost — last {data.daily.length} active day(s)</h3>
            <div className="bar-chart">
              {data.daily.map((d) => (
                <div className="bar-col" key={d.date} title={`${d.date}: ${money(d.cost)} · ${d.reqs} req`}>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ height: `${Math.max(2, (d.cost / maxDaily) * 100)}%` }}
                    />
                  </div>
                  <span className="bar-label">{d.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="usage-section">
            <h3>By model</h3>
            <table className="usage-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Requests</th>
                  <th>Input tok</th>
                  <th>Output tok</th>
                  <th>Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {data.byModel.map((m) => (
                  <tr key={m.model}>
                    <td className="mono">{m.model}</td>
                    <td>{num(m.reqs)}</td>
                    <td>{num(m.inTok)}</td>
                    <td>{num(m.outTok)}</td>
                    <td>{m.cost ? money(m.cost) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="usage-section">
            <h3>By type</h3>
            <div className="type-row">
              {data.byType.map((t) => (
                <div className="type-chip" key={t.type}>
                  <span>{TYPE_LABEL[t.type] || t.type}</span>
                  <strong>{num(t.reqs)}</strong>
                  <span className="muted small">{t.cost ? money(t.cost) : '—'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="usage-section">
            <button className="danger" onClick={() => void clear()}>
              Clear usage history
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function StatCard({
  label,
  agg,
  highlight
}: {
  label: string
  agg: UsageAgg
  highlight?: boolean
}): JSX.Element {
  return (
    <div className={'stat-card' + (highlight ? ' highlight' : '')}>
      <span className="stat-label">{label}</span>
      <span className="stat-cost">{money(agg.cost)}</span>
      <span className="stat-sub">
        {agg.reqs.toLocaleString()} req · {(agg.inTok + agg.outTok).toLocaleString()} tok
      </span>
    </div>
  )
}
