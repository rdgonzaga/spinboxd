import json

from scraper import build
from scraper.letterboxd import Blocked, Item

CONFIG = {
    "sources": {
        "shared": {"label": "Our list", "url": "u/shared/"},
        "rai": {"label": "Rai", "url": "u/rai/"},
    }
}


def item(slug, year=2000):
    return Item(slug, slug.title(), year, f"https://letterboxd.com/film/{slug}/")


def fake_scrape(results):
    def scrape(url, delay):
        got = results[url]
        if isinstance(got, Exception):
            raise got
        return got

    return scrape


def test_merge_dedupes_and_tags_sources():
    scrape = fake_scrape(
        {
            "u/shared/": [item("heat"), item("alien")],
            "u/rai/": [item("alien"), item("ran")],
        }
    )
    payload = build.run(CONFIG, {}, None, scrape=scrape)

    by_slug = {f["slug"]: f for f in payload["films"]}
    assert sorted(by_slug) == ["alien", "heat", "ran"]
    assert by_slug["alien"]["sources"] == ["shared", "rai"]
    assert by_slug["heat"]["sources"] == ["shared"]
    assert payload["sources"]["shared"]["count"] == 2
    assert payload["sources"]["rai"]["ok"]


def test_films_are_sorted_by_slug():
    scrape = fake_scrape({"u/shared/": [item("zodiac"), item("alien")], "u/rai/": []})
    payload = build.run(CONFIG, {}, None, scrape=scrape)
    assert [f["slug"] for f in payload["films"]] == ["alien", "zodiac"]


def previous_payload():
    scrape = fake_scrape({"u/shared/": [item("heat"), item("alien")], "u/rai/": [item("ran")]})
    return build.run(CONFIG, {}, None, scrape=scrape)


def test_blocked_source_keeps_previous_films():
    prev = previous_payload()
    scrape = fake_scrape({"u/shared/": [item("heat"), item("alien")], "u/rai/": Blocked("x")})

    payload = build.run(CONFIG, prev, None, scrape=scrape)

    assert payload["sources"]["rai"]["ok"] is False
    assert payload["sources"]["rai"]["error"] == "blocked"
    assert payload["sources"]["rai"]["scraped_at"] == prev["sources"]["rai"]["scraped_at"]
    assert "ran" in {f["slug"] for f in payload["films"]}


def test_shrunk_source_is_rejected():
    slugs = ["alien", "brazil", "heat", "ran"]
    prev = build.run(
        CONFIG,
        {},
        None,
        scrape=fake_scrape({"u/shared/": [item(s) for s in slugs], "u/rai/": []}),
    )
    scrape = fake_scrape({"u/shared/": [item("heat")], "u/rai/": []})

    payload = build.run(CONFIG, prev, None, scrape=scrape)

    assert payload["sources"]["shared"]["error"] == "shrunk"
    assert payload["sources"]["shared"]["count"] == 4
    assert {f["slug"] for f in payload["films"]} == set(slugs)


def test_only_refreshes_named_source():
    prev = previous_payload()
    scrape = fake_scrape({"u/shared/": [item("heat"), item("alien"), item("brazil")]})

    payload = build.run(CONFIG, prev, None, only={"shared"}, scrape=scrape)

    assert payload["sources"]["rai"] == prev["sources"]["rai"]
    assert "ran" in {f["slug"] for f in payload["films"]}
    assert "brazil" in {f["slug"] for f in payload["films"]}


def test_unchanged_scrape_leaves_file_alone(tmp_path):
    out = tmp_path / "watchlist.json"
    scrape = fake_scrape({"u/shared/": [item("heat")], "u/rai/": [item("ran")]})

    first = build.run(CONFIG, {}, None, scrape=scrape)
    assert build.write_if_changed(out, first, {})

    saved = json.loads(out.read_text("utf-8"))
    second = build.run(CONFIG, saved, None, scrape=scrape)
    assert not build.write_if_changed(out, second, saved)
    assert json.loads(out.read_text("utf-8")) == saved


class FakeTmdb:
    def lookup(self, slug, title, year):
        if slug == "heat":
            return {"tmdb_id": 1, "overview": "o", "rating": 8.1, "providers": {"stream": ["Netflix"], "rent": [], "buy": [], "link": None}}
        return None

    def save(self):
        pass


def test_build_passes_new_fields_through():
    scrape = fake_scrape({"u/shared/": [item("heat"), item("ran")], "u/rai/": []})

    films = {f["slug"]: f for f in build.run(CONFIG, {}, FakeTmdb(), scrape=scrape)["films"]}

    assert films["heat"]["overview"] == "o"
    assert films["heat"]["rating"] == 8.1
    assert films["heat"]["providers"]["stream"] == ["Netflix"]
    assert films["ran"]["overview"] is None and films["ran"]["rating"] is None and films["ran"]["providers"] is None


def test_rank_follows_page_order_per_source():
    scrape = fake_scrape({"u/shared/": [item("zodiac"), item("alien")], "u/rai/": [item("alien")]})
    payload = build.run(CONFIG, {}, None, scrape=scrape)
    by_slug = {f["slug"]: f for f in payload["films"]}
    assert by_slug["zodiac"]["rank"] == {"shared": 0}
    assert by_slug["alien"]["rank"] == {"shared": 1, "rai": 0}



def test_newest_last_reverses_rank():
    config = {"sources": {"shared": {"label": "L", "url": "u/shared/", "newest_last": True}}}
    payload = build.run(config, {}, None, scrape=fake_scrape({"u/shared/": [item("old"), item("new")]}))
    assert {f["slug"]: f["rank"]["shared"] for f in payload["films"]} == {"new": 0, "old": 1}


def test_added_is_kept_from_the_previous_run(monkeypatch):
    monkeypatch.setattr(build, "_now", lambda: "2026-01-01T00:00:00Z")
    prev = previous_payload()
    monkeypatch.setattr(build, "_now", lambda: "2026-02-01T00:00:00Z")
    scrape = fake_scrape({"u/shared/": [item("heat"), item("alien"), item("jaws")], "u/rai/": [item("ran")]})
    payload = build.run(CONFIG, prev, None, scrape=scrape)
    added = {f["slug"]: f["added"] for f in payload["films"]}
    assert added["heat"] == "2026-01-01T00:00:00Z"
    assert added["jaws"] == "2026-02-01T00:00:00Z"
