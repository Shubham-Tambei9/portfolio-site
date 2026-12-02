import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Heatmap from './Heatmap.jsx';
import { PROFILE } from '../data/profile.js';
import monkeytypeData from '../assets/monkeytype-activity.json';

/* Two activity sources, two different APIs, one presentation.
 *
 *   GitHub     — community mirror of the contribution graph (no official API).
 *                Year-scoped, so a year change means another request; results
 *                are cached so switching back is instant.
 *   Monkeytype — a static file in this repo, refreshed every 2h by the GitHub
 *                Action in .github/workflows/update-monkeytype.yml.
 *
 * Range options are derived from each source's own data — a year is only
 * offered once we know it actually contains activity, so the filter can never
 * lead to an empty grid. Each tab also fails independently. */

const GH = (u, y) => `https://github-contributions-api.jogruber.de/v4/${u}?y=${y}`;

const dayKey = (d) => d.toISOString().slice(0, 10);
const yearOf = (iso) => Number(String(iso).slice(0, 4));
const total = (days) => days.reduce((s, d) => s + (d.count || 0), 0);

/* Parse Monkeytype's sparse array into a date-keyed count map. */
function getMonkeytypeMap(data) {
  const arr = data?.testsByDays;
  const last = data?.lastDay;
  if (!Array.isArray(arr) || !last) return {};
  const byDate = {};
  arr.forEach((v, i) => {
    const d = new Date(last - (arr.length - 1 - i) * 86400000);
    if (!Number.isNaN(d.getTime())) {
      byDate[dayKey(d)] = (byDate[dayKey(d)] || 0) + (Number(v) || 0);
    }
  });
  return byDate;
}

/* Build a continuous list of days from earliest recorded date up to today. */
function expandMonkeytype(data) {
  const arr = data?.testsByDays;
  const last = data?.lastDay;
  if (!Array.isArray(arr) || !last) return [];

  const byDate = getMonkeytypeMap(data);
  const today = new Date();
  const lastDate = new Date(last);
  const endDate = today > lastDate ? today : lastDate;
  const earliestDate = new Date(last - (arr.length - 1) * 86400000);

  const out = [];
  const cur = new Date(earliestDate);
  while (cur <= endDate) {
    const k = dayKey(cur);
    out.push({ date: k, count: byDate[k] || 0 });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/* Build a full calendar year of days from a { "YYYY-MM-DD": count } map. */
function yearDaysByDate(byDate, year) {
  const out = [];
  const cur = new Date(Date.UTC(year, 0, 1));
  while (cur.getUTCFullYear() === year) {
    const k = dayKey(cur);
    out.push({ date: k, count: byDate[k] || 0 });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

function RangePicker({ options, value, onChange }) {
  if (options.length < 2) return null;
  return (
    <div className="range-picker" role="group" aria-label="Time range">
      {options.map((o) => (
        <button
          key={o.id}
          className={`range-btn ${value === o.id ? 'range-btn-on' : ''}`}
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Panel({ status, profileUrl, children }) {
  if (status === 'loading') return <div className="gh-skeleton" aria-hidden="true" />;
  if (status === 'error') {
    return (
      <div className="gh-fallback">
        <p>That service is not responding right now.</p>
        <a className="btn btn-ghost" href={profileUrl} target="_blank" rel="noreferrer">
          Open the profile ↗
        </a>
      </div>
    );
  }
  return children;
}

export default function Activity() {
  const [tab, setTab] = useState('github');

  /* ---------- GitHub ---------- */
  const [ghCache, setGhCache] = useState({});
  const [ghYears, setGhYears] = useState([]);
  const [ghRange, setGhRange] = useState('last');
  const [ghStatus, setGhStatus] = useState('loading');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch(GH(PROFILE.github, 'last'));
        if (!r.ok) throw new Error();
        const j = await r.json();
        if (!Array.isArray(j?.contributions)) throw new Error();
        const last = j.contributions.map((d) => ({ date: d.date, count: d.count || 0 }));
        if (!alive) return;
        setGhCache({ last });
        setGhStatus('ok');

        // Probe the calendar years this span touches; keep the ones with activity.
        const years = [...new Set(last.map((d) => yearOf(d.date)))].sort((a, b) => b - a);
        const probes = await Promise.all(
          years.map(async (y) => {
            try {
              const rr = await fetch(GH(PROFILE.github, y));
              if (!rr.ok) return null;
              const jj = await rr.json();
              const days = (jj?.contributions || []).map((d) => ({
                date: d.date,
                count: d.count || 0,
              }));
              return total(days) > 0 ? { y, days } : null;
            } catch {
              return null;
            }
          })
        );
        if (!alive) return;
        const good = probes.filter(Boolean);
        setGhCache((c) => ({ ...c, ...Object.fromEntries(good.map((g) => [String(g.y), g.days])) }));
        setGhYears(good.map((g) => g.y));
      } catch {
        if (alive) setGhStatus('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ---------- Monkeytype ---------- */
  const mtMap = useMemo(() => getMonkeytypeMap(monkeytypeData), []);
  const mtAll = useMemo(() => expandMonkeytype(monkeytypeData), []);
  const [mtRange, setMtRange] = useState('last');

  // Options, built only from years that actually contain activity.
  const ghOptions = [
    { id: 'last', label: 'Last 12 months' },
    ...ghYears.map((y) => ({ id: String(y), label: String(y) })),
  ];

  const mtYears = [...new Set(mtAll.filter((d) => d.count > 0).map((d) => yearOf(d.date)))].sort(
    (a, b) => b - a
  );
  const mtOptions = [
    { id: 'last', label: 'Last 12 months' },
    ...mtYears.map((y) => ({ id: String(y), label: String(y) })),
  ];

  const ghDays = ghCache[ghRange] || [];
  const mtDays =
    mtRange === 'last' ? mtAll.slice(-371) : yearDaysByDate(mtMap, Number(mtRange));

  const rangeLabel = (id) => (id === 'last' ? 'last 12 months' : `in ${id}`);

  const TABS = [
    { id: 'github', label: 'GitHub' },
    { id: 'monkeytype', label: 'Monkeytype' },
  ];

  return (
    <section className="section" id="activity">
      <div className="wrap">
        <span className="eyebrow">Activity</span>
        <h2 className="section-title">Still building, still practising.</h2>
        <p className="section-sub">
          Pulled live wherever an API exists — these are whatever the graphs say today, not
          screenshots.
        </p>

        <div className="tabs" role="tablist" aria-label="Activity sources">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`tab ${tab === t.id ? 'tab-on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="act-card">
          <AnimatePresence mode="wait">
            {tab === 'github' && (
              <motion.div
                key="github"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              >
                <Panel status={ghStatus} profileUrl={PROFILE.githubUrl}>
                  <>
                    <div className="act-head">
                      <div className="act-stats">
                        <span className="act-figure">{total(ghDays)}</span>
                        <span className="act-label">contributions · {rangeLabel(ghRange)}</span>
                      </div>
                      <div className="act-right">
                        <RangePicker options={ghOptions} value={ghRange} onChange={setGhRange} />
                        <a className="act-link" href={PROFILE.githubUrl} target="_blank" rel="noreferrer">
                          @{PROFILE.github} ↗
                        </a>
                      </div>
                    </div>
                    <Heatmap days={ghDays} ramp="green" unit="contributions" />
                  </>
                </Panel>
              </motion.div>
            )}

            {tab === 'monkeytype' && (
              <motion.div
                key="monkeytype"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              >
                <Panel status="ok" profileUrl={PROFILE.monkeytypeUrl || `https://monkeytype.com/profile/${PROFILE.monkeytype || PROFILE.github}`}>
                  <>
                    <div className="act-head">
                      <div className="act-stats">
                        <span className="act-figure">{total(mtDays)}</span>
                        <span className="act-label">typing tests · {rangeLabel(mtRange)}</span>
                      </div>
                      <div className="act-right">
                        <RangePicker options={mtOptions} value={mtRange} onChange={setMtRange} />
                        <a
                          className="act-link"
                          href={PROFILE.monkeytypeUrl || `https://monkeytype.com/profile/${PROFILE.monkeytype || PROFILE.github}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          @{PROFILE.monkeytype || PROFILE.github} ↗
                        </a>
                      </div>
                    </div>
                    <Heatmap days={mtDays} ramp="violet" unit="tests" />
                    <p className="act-note">
                      Refreshed every two hours by a GitHub Action that commits the data into this repo.
                    </p>
                  </>
                </Panel>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
