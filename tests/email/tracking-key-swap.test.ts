import "./env";
import test from "node:test";
import assert from "node:assert/strict";
import { refreshTrackingCache } from "@/lib/tracking/seventeentrack";

// Replacing SEVENTEENTRACK_API_KEY: the new 17TRACK account knows none of the old numbers.
process.env.SEVENTEENTRACK_API_KEY = "new-key";
const NUMBER = "ZS00000000001";
const OLD_EVENTS = [{ timestamp: "2026-12-20T10:00:00Z", status: "InTransit_Other", description: "Departed" }];

type Cached = { raw_status: { status: string } | null; events: unknown[] } | null;

/** Runs one refresh against a fake 17TRACK account and returns what was called and written. */
async function run(opts: { cached: Cached; marked: boolean; quotaLeft?: boolean; events?: unknown[]; status?: string }) {
  const calls: string[] = [];
  const writes: Record<string, unknown>[] = [];
  let registered = false;
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("/tracking_cache")) {
      if ((init?.method ?? "GET") === "GET") return json(opts.cached ? [opts.cached] : []);
      writes.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 201 });
    }
    const path = url.split("/").pop()!;
    calls.push(path);
    const reject = (code: number) => json({ code: 0, data: { accepted: [], rejected: [{ number: NUMBER, error: { code, message: "" } }] } });
    if (path === "register") {
      if (opts.quotaLeft === false) return reject(-18019908);
      registered = true;
      return json({ code: 0, data: { accepted: [{ number: NUMBER }], rejected: [] } });
    }
    if (!registered) return reject(-18019902);
    return json({
      code: 0,
      data: { accepted: [{ number: NUMBER, track_info: { latest_status: { status: opts.status ?? "NotFound" }, tracking: { providers: [{ events: opts.events ?? [] }] } } }] },
    });
  }) as typeof fetch;
  try {
    await refreshTrackingCache("f1", NUMBER, null, opts.marked);
  } finally {
    globalThis.fetch = original;
  }
  return { calls, writes };
}

test("parcel in transit is registered under the new key and keeps its old events", async () => {
  const { calls, writes } = await run({ cached: { raw_status: { status: "InTransit" }, events: OLD_EVENTS }, marked: true });
  assert.deepEqual(calls, ["gettrackinfo", "register", "gettrackinfo"]);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].tracking_api_registered_at);
  assert.ok(!("events" in writes[0]) && !("raw_status" in writes[0]));
});

test("new events replace the old ones once the new account has them", async () => {
  const { writes } = await run({
    cached: { raw_status: { status: "InTransit" }, events: OLD_EVENTS },
    marked: true,
    status: "OutForDelivery",
    events: [{ time_utc: "2027-01-02T08:00:00Z", description: "Out", location: null, sub_status: "OutForDelivery_Other" }],
  });
  assert.deepEqual(writes[0].raw_status, { status: "OutForDelivery" });
  assert.equal((writes[0].events as unknown[]).length, 1);
});

test("delivered parcel costs no quota and is left alone", async () => {
  const { calls, writes } = await run({ cached: { raw_status: { status: "Delivered" }, events: OLD_EVENTS }, marked: true });
  assert.deepEqual([calls, writes], [[], []]);
});

test("no quota on the new account: nothing is written", async () => {
  const { writes } = await run({ cached: { raw_status: { status: "InTransit" }, events: OLD_EVENTS }, marked: true, quotaLeft: false });
  assert.deepEqual(writes, []);
});

test("edited tracking number does not keep the old number's events", async () => {
  const { writes } = await run({ cached: { raw_status: { status: "Delivered" }, events: OLD_EVENTS }, marked: false });
  assert.deepEqual(writes[0].events, []);
});
