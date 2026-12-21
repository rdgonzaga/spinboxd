export function poolFor(data, source) {
  if (source === "all") return data.films;
  return data.films.filter((f) => f.sources.includes(source));
}

export function decadeOf(year) {
  return year ? Math.floor(year / 10) * 10 : null;
}

export function filterOptions(films) {
  const genres = new Set();
  const decades = new Set();
  const services = new Set();
  for (const f of films) {
    for (const g of f.genres || []) genres.add(g);
    for (const p of f.providers?.stream || []) services.add(p);
    const d = decadeOf(f.year);
    if (d !== null) decades.add(d);
  }
  return {
    genres: [...genres].sort(),
    decades: [...decades].sort((a, b) => a - b),
    services: [...services].sort(),
  };
}

// a film with no runtime passes a runtime cap so it never vanishes silently
export function matches(film, { maxRuntime, genre, decade, service }) {
  if (maxRuntime && film.runtime && film.runtime > maxRuntime) return false;
  if (genre && !(film.genres || []).includes(genre)) return false;
  if (decade && decadeOf(film.year) !== decade) return false;
  if (service && !(film.providers?.stream || []).includes(service)) return false;
  return true;
}

export function applyFilters(films, filters) {
  return films.filter((f) => matches(f, filters));
}

export const DEFAULT_SORT = "added";

export const SORTS = {
  added: "Recently added",
  rating: "Rating",
  runtime: "Runtime",
  year: "Release year",
  title: "Title",
  watched: "Date watched",
};

// each sort's usual direction, and what each direction reads as on the toggle
export const SORT_DIRS = {
  added: { start: "desc", desc: "Newest first", asc: "Oldest first" },
  rating: { start: "desc", desc: "Highest first", asc: "Lowest first" },
  runtime: { start: "asc", asc: "Shortest first", desc: "Longest first" },
  year: { start: "desc", desc: "Newest first", asc: "Oldest first" },
  title: { start: "asc", asc: "A to Z", desc: "Z to A" },
  watched: { start: "desc", desc: "Latest first", asc: "Earliest first" },
};

// sorts that only make sense on one tab; elsewhere the default stands in
export const TAB_SORTS = { watched: "watched" };

export function sortsFor(source) {
  return Object.keys(SORTS).filter((key) => !(key in TAB_SORTS) || TAB_SORTS[key] === source);
}

export function effectiveSort(key, source) {
  return sortsFor(source).includes(key) ? key : DEFAULT_SORT;
}

// position by added order: 0 is the newest in that source. On All and Watched, where
// lists can't be compared, the film counts as new as it is in any of its lists
export function addedRank(film, source) {
  const rank = film.rank || {};
  if (source in rank) return rank[source];
  const ranks = Object.values(rank);
  return ranks.length ? Math.min(...ranks) : Infinity;
}

const time = (iso) => (iso ? Date.parse(iso) || 0 : 0);
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function compareValues(a, b) {
  if (typeof a === "string") return collator.compare(a, b);
  if (Array.isArray(a)) {
    for (let i = 0; i < a.length; i++) {
      const d = compareValues(a[i], b[i]);
      if (d) return d;
    }
    return 0;
  }
  return a - b;
}

// dir: "asc" or "desc", defaulting to the sort's usual direction. Films missing the value
// sort last either way, and ties keep the incoming order.
// watchedAt: slug -> Date, for the Date watched sort
export function sortFilms(films, key, { source = "all", watchedAt = new Map(), dir } = {}) {
  const value = {
    // first-seen date, then page position (lower rank is newer) for films seen on the same run
    added: (f) => {
      const rank = addedRank(f, source);
      return f.added || rank !== Infinity ? [time(f.added), rank === Infinity ? -Infinity : -rank] : null;
    },
    rating: (f) => f.rating ?? null,
    runtime: (f) => f.runtime || null,
    year: (f) => f.year || null,
    title: (f) => f.title || null,
    watched: (f) => watchedAt.get(f.slug)?.getTime() ?? null,
  }[key];
  if (!value) return films;
  const sign = (dir || SORT_DIRS[key].start) === "asc" ? 1 : -1;
  return films
    .map((f, i) => [f, i, value(f)])
    .sort(([, ia, va], [, ib, vb]) => {
      if (va === null || vb === null) return (va === null) - (vb === null) || ia - ib;
      return sign * compareValues(va, vb) || ia - ib;
    })
    .map(([f]) => f);
}

export function visibleFilms(data, source, filters) {
  return applyFilters(poolFor(data, source), filters);
}

export function withoutSkipped(films, skipped) {
  return films.filter((f) => !skipped.has(f.slug));
}

export function parseCachedSkips(raw) {
  try {
    const list = JSON.parse(raw);
    return new Set(Array.isArray(list) ? list.filter((s) => typeof s === "string") : []);
  } catch {
    return new Set();
  }
}

// rejection sampling so the modulo doesn't favour low indexes
export function randomInt(n) {
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % n;
}
