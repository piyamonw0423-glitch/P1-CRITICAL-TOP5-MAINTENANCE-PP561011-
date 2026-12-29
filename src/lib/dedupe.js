// Duplicate Top 5 jobs: same WO number, or (without a WO) same plant + issue text.
import { normWo } from './cmms.js';

export const jobKey = (j) => (j.wo && normWo(j.wo)) || `${j.plant}|${String(j.issue || '').trim().toLowerCase()}`;

/** Another job (not `job` itself) that already uses the same WO number, if any. */
export const sameWo = (jobs, job) => job.wo && jobs.find((j) => j.id !== job.id && j.wo && normWo(j.wo) === normWo(job.wo));

const filled = (j) => ['action', 'owner', 'team', 'note'].filter((f) => String(j[f] || '').trim()).length;

/**
 * Groups of duplicate jobs with the one to keep: most photos, then highest progress,
 * then most details filled in, then the higher priority (lower rank).
 * Returns [{ key, keep, remove: [] }] for groups with more than one job.
 */
export function findDuplicates(jobs) {
  const groups = new Map();
  jobs.forEach((j) => { const k = jobKey(j); (groups.get(k) || groups.set(k, []).get(k)).push(j); });
  return [...groups.entries()].filter(([, g]) => g.length > 1).map(([key, g]) => {
    const sorted = [...g].sort((a, b) => (b.photos?.length || 0) - (a.photos?.length || 0)
      || (b.progress || 0) - (a.progress || 0) || filled(b) - filled(a) || (a.rank || 99) - (b.rank || 99));
    return { key, keep: sorted[0], remove: sorted.slice(1) };
  });
}

// Words that say little about which machine a job is on.
const STOP = new Set(['repair', 'check', 'inspect', 'inspection', 'change', 'leak', 'line', 'the', 'for', 'and', 'with', 'need', 'from', 'damage', 'follow', 'plant', 'work', 'งาน', 'ซ่อม']);
const words = (s) => String(s || '').toLowerCase().replace(/^\s*(pp|tg)\s*\d+(\.\d+)?\s*:?/, ' ')
  .split(/[^a-z0-9.#]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^pp\d+$/.test(w));
// "pump a" vs "pump c": the same word followed by a different unit letter/number means different equipment.
const units = (s) => Object.fromEntries([...String(s || '').toLowerCase().matchAll(/\b([a-z]{3,})\s+([a-z0-9])\b/g)].map((m) => [m[1], m[2]]));

/**
 * The same job written twice in two lists (e.g. a follow-up that is already a BD job): same plant and same WO,
 * or the same equipment code (a word with a digit, like 462C001), or at least two key words in common
 * with no conflicting unit letter ("pump A" ≠ "pump C").
 */
export function similarJob(a, b) {
  if (Number(a.plant) !== Number(b.plant)) return false;
  if (a.wo && b.wo) return normWo(a.wo) === normWo(b.wo);
  const ua = units(a.issue), ub = units(b.issue);
  if (Object.keys(ua).some((k) => ub[k] && ub[k] !== ua[k])) return false;
  const wa = new Set(words(a.issue)), shared = words(b.issue).filter((w, i, all) => wa.has(w) && all.indexOf(w) === i);
  return shared.some((w) => /\d/.test(w) && w.length >= 4) || shared.length >= 2;
}
