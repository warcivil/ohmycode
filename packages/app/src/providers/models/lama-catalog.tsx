import { useQuery, useQueryClient } from "@tanstack/solid-query"
import { createContext, createSignal, onCleanup, useContext, type Accessor, type ParentProps } from "solid-js"
import { LamaAccountRpc } from "@opencode/schema/lama-account"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

import { decodeCatalog, lamaStatus, routeIds } from "./lama-rates"

async function get(path: string, force: boolean) {
  const response = await fetch(`https://ohmylama.ru/api/${path}`, {
    cache: force ? "no-store" : undefined,
    signal: AbortSignal.timeout(12_000),
  })
  if (response.status === 404 && path === "models/desktop/snapshot") return undefined
  if (!response.ok) throw new Error(`LAMA catalog: HTTP ${response.status}`)
  return response.json()
}

const cacheKey = "ohmycode.public-rates.v1"
function cached() {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey) ?? "null")
    if (data && Date.now() - data.timestamp < 900_000) return decodeCatalog(data.snapshot)
  } catch {
    return undefined
  }
}

function createCatalog() {
  let forceNext = false
  let legacyUntil = 0
  const snapshot = useQuery(() => ({
    queryKey: ["lama", "snapshot"],
    placeholderData: cached(),
    queryFn: async () => {
      const probe = forceNext || Date.now() >= legacyUntil
      const current = probe ? await get("models/desktop/snapshot", forceNext) : undefined
      if (probe) legacyUntil = current ? 0 : Date.now() + 300_000
      const result = decodeCatalog(current ?? (await legacy(forceNext)))
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), snapshot: { ...result, models: {} } }))
      } catch {
        /* Storage may be disabled. Keep the in-memory snapshot. */
      }
      return result
    },
    staleTime: 45_000,
    refetchInterval: 60_000,
    retry: 1,
  }))
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 30_000)
  onCleanup(() => clearInterval(timer))
  const prices = () => (snapshot.isError && now() - snapshot.dataUpdatedAt > 900_000 ? undefined : snapshot.data)
  const state = (model: string, route?: string) => {
    if (snapshot.isError || now() - snapshot.dataUpdatedAt > 120_000) return "unknown"
    const entry = snapshot.data?.models[model]
    return lamaStatus(route ? entry?.providers?.[route] : entry)
  }
  return {
    prices,
    pricesLoading: () => snapshot.isFetching && !prices(),
    health: (model: string) => snapshot.data?.models[model],
    ids: (model: string) => routeIds(prices(), model),
    state,
    refetch: async () => {
      forceNext = true
      try {
        await snapshot.refetch()
      } finally {
        forceNext = false
      }
      setNow(Date.now())
    },
  }
}

// Older servers have separate public endpoints. Share history across all route dialogs.
async function legacy(force: boolean) {
  const [rates, status] = await Promise.all([get("models/prices", force), get("status", force).catch(() => undefined)])
  const models = status?.models ?? {}
  for (const [model, row] of Object.entries(models) as [string, Record<string, unknown>][]) {
    if (!rates.routes?.[model]) continue
    for (const entry of [row, ...Object.values((row.providers ?? {}) as Record<string, Record<string, unknown>>)]) {
      entry.history = { "24h": entry.uptime_24h ?? null }
    }
  }
  return { ...rates, models }
}

const Context = createContext<ReturnType<typeof createCatalog>>()

export function LamaCatalogProvider(props: ParentProps) {
  return <Context.Provider value={createCatalog()}>{props.children}</Context.Provider>
}

export const useLamaCatalog = () => useContext(Context)

export function useLamaModelRefresh(directory: Accessor<string | undefined>) {
  const sdk = useServerSDK()
  const data = useData()
  const catalog = useLamaCatalog()
  const queryClient = useQueryClient()
  const [refreshing, setRefreshing] = createSignal(false)

  const refresh = async () => {
    if (refreshing()) return
    setRefreshing(true)

    try {
      const dir = directory()
      const ref = dir ? { directory: dir } : undefined
      await sdk.api.rpc
        .call({
          rpcID: LamaAccountRpc.id,
          method: "refresh",
          input: {},
          location: ref,
        })
        .catch(() => undefined)
      const resolved = ref ?? data.location.default()
      data.location.provider.invalidate(resolved)
      data.location.model.invalidate(resolved)
      await Promise.allSettled([
        data.location.provider.sync(resolved),
        data.location.model.sync(resolved),
        catalog?.refetch(),
        queryClient.invalidateQueries({ queryKey: ["lama", "account", sdk.url] }),
      ])
    } finally {
      setRefreshing(false)
    }
  }

  return { refreshing, refresh }
}
