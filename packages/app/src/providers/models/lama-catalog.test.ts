import { afterEach, expect, setSystemTime, test } from "bun:test"
import { Schema } from "effect"
import { decodeCatalog, Prices, lamaPrice, lamaStatus, routeIds, routeLayout } from "./lama-rates"

afterEach(() => setSystemTime())

test("LAMA prices use longest alias and preserve missing cache prices", () => {
  const prices = {
    unit: "USD/1M tokens" as const,
    usd_rub_rate: 88,
    prices: { "gpt-6": [1, 4], "gpt-6-sol": [0.9, 3.6, 0.12, 0.9], "grok-4.7": [0.5, 1.5, 0.125] },
  }

  expect(lamaPrice(prices, "gpt-6-sol-latest")).toEqual([0.9, 3.6, 0.12, 0.9])
  expect(lamaPrice(prices, "grok-4.7")?.[3]).toBeUndefined()
  expect(lamaPrice(prices, "unknown")).toBeUndefined()
  expect(lamaPrice(undefined, "grok-4.7")).toBeUndefined()
})

test("LAMA health distinguishes failures, slow responses and expired checks", () => {
  setSystemTime(new Date("2026-10-06T12:00:00Z"))
  const health = { is_up: true, ttft_ms: 1200, checked_at: "2026-10-06T11:59:00Z" }

  const rows = [
    [health, "up"],
    [{ ...health, is_up: null }, "unknown"],
    [{ ...health, api_temporarily_disabled: true }, "down"],
    [{ ...health, is_up: false }, "down"],
    [{ ...health, live_status: "red" }, "down"],
    [{ ...health, live_status: "orange" }, "slow"],
    [{ ...health, ttft_ms: 30000 }, "slow"],
    [{ ...health, checked_at: "2026-10-06T10:44:00Z" }, "unknown"],
    [{ ...health, checked_at: "invalid" }, "unknown"],
    [{ ...health, checked_at: null }, "unknown"],
    [undefined, "unknown"],
  ] as const

  for (const [input, output] of rows) expect(lamaStatus(input)).toBe(output)
})

test("fixed request prices never inherit token or cache prices from a prefix", () => {
  const prices = {
    unit: "USD/1M tokens" as const,
    usd_rub_rate: 88,
    prices: { "glm-5.3-flash": [0.2, 1, 0.02] },
    request_prices_rub: { "glm-5.3-flash-uncensored": 0.23 },
  }

  expect(lamaPrice(prices, "glm-5.3-flash-uncensored")).toBeUndefined()
  expect(lamaPrice(prices, "glm-5.3-flash")).toEqual([0.2, 1, 0.02])
})

test("missing cache write rates do not hide unrelated models or become free writes", () => {
  const prices = Schema.decodeUnknownSync(Prices)({
    unit: "USD/1M tokens",
    usd_rub_rate: 88,
    prices: { "gpt-6.2-sol-r2": [0.52, 1.79, 0.09, null, null], "glm-5.4": [0.29, 0.9] },
  })

  expect(lamaPrice(prices, "glm-5.4")).toEqual([0.29, 0.9])
  expect(lamaPrice(prices, "gpt-6.2-sol-r2")).toEqual([0.52, 1.79, 0.09, null, null])
})

test("route layout preserves disabled positions without overriding a new server order", () => {
  const ids = ["r1", "r2", "r3", "r4"]
  expect(routeLayout(ids, ["r2", "r4"], ids)).toEqual(ids)
  expect(routeLayout(ids, ["r4", "r2"], ids)).toEqual(["r4", "r2", "r1", "r3"])
  expect(routeLayout(["r2", "r3"], ["r2"], ids)).toEqual(["r2", "r3"])
})

test("only catalogued routes with valid tariffs count, including a fourth route", () => {
  const ids = ["r4", "r1", "r2", "r3"]
  const prices = {
    unit: "USD/1M tokens" as const,
    usd_rub_rate: 88,
    prices: Object.fromEntries(ids.map((id) => ["m-" + id, [0, 1, null]])),
    routes: { m: Object.fromEntries(ids.map((id) => [id, "m-" + id])) },
  }
  expect(routeIds(prices, "m")).toEqual(["r1", "r2", "r3", "r4"])
  expect(routeIds({ ...prices, routes: { m: { r1: "m-r1", r2: "m-r3" } } }, "m")).toEqual(["r1"])
  expect(routeIds(prices, "other")).toEqual([])
})

test("invalid or missing status never hides prices or fabricates availability", () => {
  const prices = { unit: "USD/1M tokens", usd_rub_rate: 90, prices: { m: [1, 2, null] } }
  for (const models of [undefined, { m: { is_up: "bad" } }]) {
    const data = decodeCatalog({ ...prices, models })
    expect(lamaPrice(data, "m")).toEqual([1, 2, null])
    expect(lamaStatus(data.models.m)).toBe("unknown")
  }
})

test("Auto follows the current service order without renumbering, duplicating or hiding valid routes", () => {
  const row = { checked_at: null, ttft_ms: null, is_up: null }
  const ids = ["r1", "r2", "r3"]
  const catalog = decodeCatalog({
    unit: "USD/1M tokens",
    usd_rub_rate: 100,
    prices: Object.fromEntries(ids.map((id) => ["m-" + id, [0.1, 1]])),
    routes: { m: Object.fromEntries(ids.map((id) => [id, "m-" + id])) },
    models: {
      m: {
        ...row,
        auto_order: ["r3", "r4", "r3", "r1"],
        providers: { r1: { ...row, cache_read_pct: 0, is_base: true }, r3: { ...row, cache_read_pct: 72.25 } },
      },
    },
  })
  const routes = routeIds(catalog, "m")
  expect(routes).toEqual(["r3", "r1", "r2"])
  expect(routeLayout(routes, ["r2", "r1"])).toEqual(["r2", "r1", "r3"])
  expect(catalog.models.m.providers?.r1.is_base).toBe(true)
  expect(catalog.models.m.providers?.r1.cache_read_pct).toBe(0)
  expect(catalog.models.m.providers?.r3.cache_read_pct).toBe(72.25)
  expect(catalog.models.m.cache_read_pct).toBeUndefined()
})

test("models without route aliases expose their common ID, including inherited and per-request tariffs", () => {
  const catalog = decodeCatalog({
    unit: "USD/1M tokens",
    usd_rub_rate: 100,
    prices: { "claude-sonnet-5.6": [2, 10, 0.1, 2.5, 4], minimax: [1, 2], broken: [1, 2] },
    request_prices_rub: { fixed: 0.23 },
    routes: { broken: { r1: "missing" } },
    models: {},
  })
  for (const id of ["claude-sonnet-5.6", "minimax-m2.5", "fixed"]) {
    expect(routeIds(catalog, id)).toEqual(["common"])
  }
  expect(routeIds(catalog, "broken")).toEqual([])
  expect(routeIds(catalog, "unknown")).toEqual([])
})
