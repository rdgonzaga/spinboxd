// The refresh button: starts the `update` workflow, waits for its run, then loads the new
// watchlist.json straight from the data branch (the Pages CDN can serve the old one for
// up to 10 minutes, and it ignores query strings, so the site's own copy can't be trusted yet).

const REPO = "rdgonzaga/spinboxd";
const WORKFLOW = "update.yml";
const API = "https://api.github.com";
const POLL_MS = 10_000;
const TIMEOUT_MS = 12 * 60_000;

export class RefreshError extends Error {
  constructor(message, { status, url } = {}) {
    super(message);
    this.status = status;
    this.url = url;
  }
}

// opts.fetch, opts.sleep and opts.now are for tests
export async function refreshLists(token, onStatus = () => {}, opts = {}) {
  const fetchFn = opts.fetch || fetch.bind(globalThis);
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now || Date.now;

  async function gh(path, init = {}) {
    const res = await fetchFn(`${API}${path}`, {
      cache: "no-store",
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...init.headers,
      },
    });
    if (!res.ok) {
      const why = res.status === 401 ? "the GitHub token was rejected" : res.status === 403 || res.status === 404 ? "the GitHub token can't run the workflow" : `GitHub returned ${res.status}`;
      throw new RefreshError(why, { status: res.status });
    }
    return res;
  }

  const runsPath = `/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=5`;
  const latestId = async () => {
    const { workflow_runs: runs = [] } = await (await gh(runsPath)).json();
    return runs.length ? Math.max(...runs.map((r) => r.id)) : 0;
  };

  onStatus("starting");
  // run ids only grow, so the new run is the first one past the newest before dispatch
  const before = await latestId();
  await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main" }),
  });

  const start = now();
  let run = null;
  while (now() - start < TIMEOUT_MS) {
    await sleep(run ? POLL_MS : 3000);
    if (!run) {
      const { workflow_runs: runs = [] } = await (await gh(runsPath)).json();
      run = runs.filter((r) => r.id > before).sort((a, b) => a.id - b.id)[0] || null;
      if (!run) continue;
    } else {
      run = await (await gh(`/repos/${REPO}/actions/runs/${run.id}`)).json();
    }
    if (run.status === "completed") break;
    onStatus(run.status === "in_progress" ? "running" : "queued");
  }
  if (!run || run.status !== "completed") {
    throw new RefreshError("the update is taking too long", { url: run?.html_url });
  }

  // the run saves the data branch before it deploys, so even a failed deploy left fresh data
  const res = await gh(`/repos/${REPO}/contents/site/data/watchlist.json?ref=data`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  return { data: await res.json(), ok: run.conclusion === "success", url: run.html_url };
}
