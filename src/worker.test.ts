import type { OrcaWorkerApi } from "orca/worker";
import { assert, mockHost, mountWorker, test } from "orca/testing";
import type { ProviderUsage } from "./protocol";
import { deactivate, start, statusText, type Fetchers } from "./worker";

const ok = (id: ProviderUsage["id"], used: number) => async () => ({
  id,
  name: id,
  source: id,
  status: "ok" as const,
  windows: [{ id: "w", label: "5時間枠", usedPercent: used, resetsAt: null }],
  notes: [],
});

function moduleWith(fetchers: Fetchers) {
  return {
    default: (orca: OrcaWorkerApi) => start(orca, fetchers),
    deactivate,
  };
}

test("refresh gathers every provider and keeps a failed one apart", async () => {
  const host = mockHost();
  const worker = await mountWorker(
    moduleWith({
      claude: ok("claude", 28),
      codex: ok("codex", 25),
      gemini: async () => {
        throw new Error("not signed in");
      },
    }),
    { host },
  );
  try {
    const s = await worker.request("usage.refresh");
    assert.deepEqual(
      s.providers.map((p) => [p.id, p.status]),
      [
        ["claude", "ok"],
        ["codex", "ok"],
        ["gemini", "error"],
      ],
    );
    assert.equal(s.providers[2].error, "not signed in");
    assert.equal(statusText(s), "Claude 28% · GPT 25% · Gemini !");
    assert.equal(s.refreshing, false);
    assert.ok(worker.posts.some((p) => p.event === "usage.changed"));
    assert.deepEqual(worker.refusals, []);
  } finally {
    await worker.deactivate();
  }
});

test("a failure keeps the last good numbers", async () => {
  let fail = false;
  const worker = await mountWorker(
    moduleWith({
      claude: async () => {
        if (fail) throw new Error("timeout");
        return ok("claude", 40)();
      },
      codex: ok("codex", 1),
      gemini: ok("gemini", 2),
    }),
  );
  try {
    await worker.request("usage.refresh");
    fail = true;
    const s = await worker.request("usage.refresh");
    assert.equal(s.providers[0].status, "error");
    assert.equal(s.providers[0].windows[0].usedPercent, 40);
  } finally {
    await worker.deactivate();
  }
});
