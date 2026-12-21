import test from "node:test";
import assert from "node:assert/strict";
import { RefreshError, refreshLists } from "../../site/js/refresh.js";

const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });

// fakes the GitHub API: one older run, then the dispatched run shows up and finishes
function fakeGithub({ conclusion = "success", dispatchStatus = 204 } = {}) {
  const calls = [];
  let polls = 0;
  const fetch = async (url, init = {}) => {
    calls.push([init.method || "GET", url]);
    if (url.endsWith("/dispatches")) return json(null, dispatchStatus);
    if (url.includes("/runs?")) {
      polls++;
      const runs = [{ id: 10, status: "completed" }];
      if (polls > 2) runs.unshift({ id: 11, status: "queued", html_url: "run/11" });
      return json({ workflow_runs: runs });
    }
    if (url.endsWith("/runs/11")) return json({ id: 11, status: "completed", conclusion, html_url: "run/11" });
    if (url.includes("/contents/site/data/watchlist.json?ref=data")) return json({ generated_at: "new" });
    throw new Error(`unexpected ${url}`);
  };
  return { fetch, calls };
}

const fast = { sleep: async () => {}, now: Date.now };

test("refreshLists dispatches, waits for the new run, then reads the data branch", async () => {
  const gh = fakeGithub();
  const seen = [];
  const out = await refreshLists("tok", (s) => seen.push(s), { ...fast, fetch: gh.fetch });
  assert.deepEqual(out, { data: { generated_at: "new" }, ok: true, url: "run/11" });
  assert.deepEqual(seen, ["starting", "queued"]);
  assert.equal(gh.calls.filter(([m]) => m === "POST").length, 1);
});

test("refreshLists still returns the data when the run failed", async () => {
  const gh = fakeGithub({ conclusion: "failure" });
  const out = await refreshLists("tok", () => {}, { ...fast, fetch: gh.fetch });
  assert.equal(out.ok, false);
  assert.equal(out.data.generated_at, "new");
});

test("refreshLists explains a rejected token", async () => {
  const gh = fakeGithub({ dispatchStatus: 401 });
  await assert.rejects(refreshLists("bad", () => {}, { ...fast, fetch: gh.fetch }), (e) => e instanceof RefreshError && /rejected/.test(e.message));
});
