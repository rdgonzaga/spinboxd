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

// missing values sort last either way; ties keep list order
export const SORTS = {
  added: "Recently added",
  rating: "Rating",
  runtime: "Shortest",
  year: "Newest",
  title: "Title",
  watched: "Date watched",
};

// sorts that only make sense on one tab; elsewhere the default stands in
export const TAB_SORTS = { watched: "watched" };

export function sortsFor(source) {
  return Object.keys(SORTS).filter((key) => !(key in TAB_SORTS) || TAB_SORTS[key] === source);
}

export function effectiveSort(key, source) {
  return sortsFor(source).includes(key) ? key : "rating";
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

// watchedAt: slug -> Date, for the Date watched sort
export function sortFilms(films, key, { source = "all", watchedAt = new Map() } = {}) {
  const day = (f) => watchedAt.get(f.slug)?.getTime() ?? -Infinity;
  const by = {
    watched: (a, b) => day(b) - day(a),
    // newest first-seen date, then page position for films first seen on the same run
    added: (a, b) => time(b.added) - time(a.added) || addedRank(a, source) - addedRank(b, source),
    rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
    runtime: (a, b) => (a.runtime || Infinity) - (b.runtime || Infinity),
    year: (a, b) => (b.year || -1) - (a.year || -1),
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }),
  }[key];
  if (!by) return films;
  // stable: ties keep the incoming order; Infinity - Infinity is NaN, so treat it as a tie
  return films
    .map((f, i) => [f, i])
    .sort((a, b) => by(a[0], b[0]) || a[1] - b[1])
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
