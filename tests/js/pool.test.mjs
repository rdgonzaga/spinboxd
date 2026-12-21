import test from "node:test";
import assert from "node:assert/strict";
import { decadeOf, effectiveSort, filterOptions, matches, sortFilms, sortsFor, visibleFilms } from "../../site/js/pool.js";

const film = (slug, o = {}) => ({ slug, year: 1999, runtime: 100, genres: ["Drama"], sources: ["shared"], ...o });
const NONE = { maxRuntime: null, genre: null, decade: null, service: null };

test("decadeOf", () => {
  assert.equal(decadeOf(1994), 1990);
  assert.equal(decadeOf(2000), 2000);
  assert.equal(decadeOf(null), null);
});

test("runtime cap keeps shorter films and films with unknown runtime", () => {
  const f = { ...NONE, maxRuntime: 120 };
  assert.equal(matches(film("a", { runtime: 120 }), f), true);
  assert.equal(matches(film("a", { runtime: 121 }), f), false);
  assert.equal(matches(film("a", { runtime: null }), f), true);
});

test("genre filter", () => {
  const f = { ...NONE, genre: "Comedy" };
  assert.equal(matches(film("a", { genres: ["Comedy", "Drama"] }), f), true);
  assert.equal(matches(film("a", { genres: ["Drama"] }), f), false);
  assert.equal(matches(film("a", { genres: null }), f), false);
});

test("decade filter, unknown year fails", () => {
  const f = { ...NONE, decade: 1990 };
  assert.equal(matches(film("a", { year: 1994 }), f), true);
  assert.equal(matches(film("a", { year: 2001 }), f), false);
  assert.equal(matches(film("a", { year: null }), f), false);
});

test("no filters matches everything", () => {
  assert.equal(matches(film("a", { runtime: null, year: null, genres: null }), NONE), true);
});

test("filterOptions are sorted and de-duplicated", () => {
  const films = [
    film("a", { genres: ["Drama", "Comedy"], year: 2005 }),
    film("b", { genres: ["Comedy"], year: 1994 }),
    film("c", { genres: null, year: null, providers: { stream: ["Netflix", "HBO Max"] } }),
    film("d", { providers: { stream: ["Netflix"] } }),
  ];
  assert.deepEqual(filterOptions(films), {
    genres: ["Comedy", "Drama"],
    decades: [1990, 2000],
    services: ["HBO Max", "Netflix"],
  });
});

test("service filter matches streaming providers only", () => {
  const f = { ...NONE, service: "Netflix" };
  assert.equal(matches(film("a", { providers: { stream: ["Netflix"] } }), f), true);
  assert.equal(matches(film("b", { providers: { stream: [], rent: ["Netflix"] } }), f), false);
  assert.equal(matches(film("c"), f), false);
});

test("sortFilms keeps list order for ties and puts missing values last", () => {
  const films = [
    film("a", { rating: null, runtime: null, year: null }),
    film("b", { rating: 6, runtime: 120, year: 1990 }),
    film("c", { rating: 8, runtime: 90, year: 2010 }),
    film("d", { rating: 8, runtime: 90, year: 2010 }),
  ];
  const slugs = (key) => sortFilms(films, key).map((x) => x.slug).join("");
  assert.equal(slugs("rating"), "cdba");
  assert.equal(slugs("runtime"), "cdba");
  assert.equal(slugs("year"), "cdba");
});

test("visibleFilms applies source then filters; zero matches is empty", () => {
  const data = {
    films: [
      film("a", { sources: ["shared"], runtime: 90 }),
      film("b", { sources: ["rai"], runtime: 90 }),
      film("c", { sources: ["shared"], runtime: 150 }),
    ],
  };
  assert.deepEqual(visibleFilms(data, "shared", { ...NONE, maxRuntime: 120 }).map((f) => f.slug), ["a"]);
  assert.deepEqual(visibleFilms(data, "all", NONE).map((f) => f.slug), ["a", "b", "c"]);
  assert.deepEqual(visibleFilms(data, "shared", { ...NONE, genre: "Horror" }), []);
});

const sortFilm = (slug, extra) => ({ slug, title: slug, ...extra });

test("sortFilms added: newest date first, then position in the tab's list", () => {
  const films = [
    sortFilm("old", { added: "2026-01-01T00:00:00Z", rank: { rai: 0 } }),
    sortFilm("b", { added: "2026-03-01T00:00:00Z", rank: { rai: 2 } }),
    sortFilm("a", { added: "2026-03-01T00:00:00Z", rank: { rai: 1 } }),
    sortFilm("undated", { rank: { rai: 3 } }),
  ];
  assert.deepEqual(sortFilms(films, "added", { source: "rai" }).map((f) => f.slug), ["a", "b", "old", "undated"]);
});

test("sortFilms added on All: newest position in any list", () => {
  const films = [
    sortFilm("c", { rank: { rai: 1 } }),
    sortFilm("b", { rank: { shared: 2, rai: 5 } }),
    sortFilm("a", { rank: { shared: 0 } }),
    sortFilm("none", {}),
  ];
  assert.deepEqual(sortFilms(films, "added", { source: "all" }).map((f) => f.slug), ["a", "c", "b", "none"]);
});

test("sortFilms title ignores case and orders numbers naturally", () => {
  const films = [sortFilm("x", { title: "heat" }), sortFilm("y", { title: "12 Angry Men" }), sortFilm("z", { title: "2 Fast" }), sortFilm("w", { title: "Alien" })];
  assert.deepEqual(sortFilms(films, "title").map((f) => f.title), ["2 Fast", "12 Angry Men", "Alien", "heat"]);
});

test("sortFilms watched: most recent first, undated last", () => {
  const watchedAt = new Map([["a", new Date("2026-01-01")], ["b", new Date("2026-06-01")]]);
  const films = [sortFilm("none"), sortFilm("a"), sortFilm("b")];
  assert.deepEqual(sortFilms(films, "watched", { watchedAt }).map((f) => f.slug), ["b", "a", "none"]);
});

test("Date watched only offered on the Watched tab", () => {
  assert.ok(sortsFor("watched").includes("watched"));
  assert.ok(!sortsFor("shared").includes("watched"));
  assert.equal(effectiveSort("watched", "shared"), "rating");
  assert.equal(effectiveSort("watched", "watched"), "watched");
});

test("sortFilms dir flips the order but keeps missing values last", () => {
  const films = [
    film("a", { rating: null, runtime: null, year: null }),
    film("b", { rating: 6, runtime: 120, year: 1990 }),
    film("c", { rating: 8, runtime: 90, year: 2010 }),
  ];
  const slugs = (key, dir) => sortFilms(films, key, { dir }).map((x) => x.slug).join("");
  assert.equal(slugs("rating", "asc"), "bca");
  assert.equal(slugs("runtime", "desc"), "bca");
  assert.equal(slugs("year", "asc"), "bca");
});

test("sortFilms title Z to A and added oldest first", () => {
  const titled = [sortFilm("x", { title: "Alien" }), sortFilm("y", { title: "heat" })];
  assert.deepEqual(sortFilms(titled, "title", { dir: "desc" }).map((f) => f.title), ["heat", "Alien"]);
  const films = [
    sortFilm("new", { added: "2026-03-01T00:00:00Z", rank: { rai: 0 } }),
    sortFilm("mid", { added: "2026-03-01T00:00:00Z", rank: { rai: 1 } }),
    sortFilm("old", { added: "2026-01-01T00:00:00Z", rank: { rai: 2 } }),
  ];
  assert.deepEqual(sortFilms(films, "added", { source: "rai", dir: "asc" }).map((f) => f.slug), ["old", "mid", "new"]);
});
