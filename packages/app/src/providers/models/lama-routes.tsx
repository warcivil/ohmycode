import { createMemo, createSignal, For, Show, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import { useQueryClient } from "@tanstack/solid-query"
import { Schema } from "effect"
import { LamaAccount, LamaAccountRpc, SavedOrder } from "@opencode/schema/lama-account"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useLamaAccount } from "./lama-account"
import { useLamaCatalog } from "./lama-catalog"
import { lamaPrice, lamaStatus, routeLayout } from "./lama-rates"
import { RouteIcon } from "./route-icon"
import gpt from "./route-icons/openai.svg"
import glm from "./route-icons/zhipu.svg"
import kimi from "./route-icons/kimi.svg"
import gemini from "./route-icons/gemini.svg"
import deepseek from "./route-icons/deepseek-color.svg"
import qwen from "./route-icons/qwen-color.svg"
import minimax from "./route-icons/minimax-color.svg"
import "./lama-routes.css"

type State = ReturnType<typeof lamaStatus>
const online = (state: State) => state === "up" || state === "slow"
const icons: Record<string, string> = { gpt, glm, gemini, kimi, deepseek, qwen, minimax }
export function LamaRoutes(props: { model: string }) {
  const catalog = useLamaCatalog()
  if (!catalog) return null
  const ids = createMemo(() => catalog.ids(props.model))
  const account = useLamaAccount(() => ids().length > 1)
  const language = useLanguage()
  const sdk = useServerSDK()
  const client = useQueryClient()
  const [open, setOpen] = createSignal(false)
  const orders = () => (account.data?.status === "ready" && !account.isError ? account.data.desktop_routes : undefined)
  const order = createMemo(() =>
    ids().length <= 1 ? [] : (orders()?.[props.model] ?? []).filter((id) => ids().includes(id)),
  )
  const active = () => (order().length ? order() : ids())
  const health = (id: string) => catalog.state(props.model, id === "common" ? undefined : id)
  const count = () => active().filter((id) => online(health(id))).length
  const unknown = () => active().some((id) => health(id) === "unknown")
  const warning = () => order().length && health(active()[0]) === "down"
  const save = async (next: string[]) => {
    if (!orders()) return false
    const model = props.model
    const response = await sdk.api.rpc.call({
      rpcID: LamaAccountRpc.id,
      method: "saveRoutes",
      input: { model, order: next },
    })
    if (!Schema.decodeUnknownSync(SavedOrder)(response.output).saved) return false
    const queryKey = ["lama", "account", sdk.url]
    await client.cancelQueries({ queryKey })
    client.setQueryData<typeof LamaAccount.Type>(queryKey, (data) =>
      data?.status === "ready" ? { ...data, desktop_routes: { ...data.desktop_routes, [model]: next } } : data,
    )
    return true
  }
  return (
    <Show when={ids().length > 0}>
      <button
        type="button"
        class="omc-routes"
        aria-haspopup="dialog"
        aria-expanded={open()}
        onClick={() => setOpen(true)}
        data-state={!count() && !unknown() ? "down" : warning() ? "slow" : "normal"}
        title={language.t("lama.routes.title")}
      >
        <RouteIcon name="route" size={15} />
        {language.t("lama.routes.title")} {unknown() ? "?" : count()}/{active().length}
      </button>
      <Show when={open() && JSON.stringify([props.model, ids().slice().sort(), order(), !!orders()])} keyed>
        {(_ids) => (
          <RouteDialog
            model={props.model}
            ids={ids()}
            order={order()}
            close={() => setOpen(false)}
            health={health}
            save={save}
            writable={!!orders()}
          />
        )}
      </Show>
    </Show>
  )
}

function RouteDialog(props: {
  model: string
  ids: string[]
  order: readonly string[]
  health: (id: string) => State
  save: (order: string[]) => Promise<boolean>
  writable: boolean
  close: () => void
}) {
  const catalog = useLamaCatalog()!
  const language = useLanguage()
  const t = language.t
  const key = "lama.routeLayout." + props.model
  const initial = props.order
  const previous = sessionStorage.getItem(key)?.split(",") ?? []
  const multiple = props.ids.length > 1
  const layout = routeLayout(props.ids, initial, initial.length ? previous : [])
  const [draft, set] = createStore({
    manual: !!initial.length,
    layout,
    disabled: initial.length ? layout.filter((id) => !initial.includes(id)) : [],
    selected: initial[0] ?? props.ids[0],
    long: false,
    common: false,
    saving: false,
    failed: false,
    copied: "",
    drag: "",
  })
  let dialog!: HTMLDialogElement
  let timer: ReturnType<typeof setTimeout>
  onMount(() => dialog.showModal())
  onCleanup(() => {
    clearTimeout(timer)
    dialog.close()
  })
  const direct = props.ids[0] === "common"
  const label = (id: string) => t("lama.routes.route", { n: direct ? "1" : id.slice(1) })
  const order = () => (draft.manual ? draft.layout : props.ids)
  const enabled = createMemo(() => order().filter((id) => !draft.manual || !draft.disabled.includes(id)))
  const available = () => enabled().filter((id) => online(props.health(id)))
  const unknown = () => enabled().some((id) => props.health(id) === "unknown")
  const warn = () => draft.manual && props.health(enabled()[0]) === "down"
  const dirty = () =>
    initial.join(",") !== (draft.manual ? enabled().join(",") : "") || draft.layout.join(",") !== layout.join(",")
  const hint = () => {
    if (!available().length)
      return t(unknown() ? "lama.routes.missing" : enabled().length === 1 ? "lama.routes.offline" : "lama.routes.none")
    if (!multiple) return t("lama.routes.single")
    if (!draft.manual) return t("lama.routes.byPrice")
    if (enabled().length === 1) return t("lama.routes.only")
    if (warn()) return t("lama.routes.warn", { route: label(available()[0]) })
    return t("lama.routes.hint")
  }
  const move = (id: string, target: number) => {
    const copy = draft.layout.slice()
    if (!copy.includes(id) || target < 0 || target >= copy.length) return
    copy.splice(copy.indexOf(id), 1)
    copy.splice(target, 0, id)
    set("layout", copy)
  }
  const inspect = (id: string) => {
    set({ selected: id, common: false })
    if (matchMedia("(max-width:720px)").matches) dialog.querySelector("section")?.scrollIntoView()
  }
  const toggle = (id: string) => {
    if (enabled().length === 1 && enabled().includes(id)) return
    set("disabled", (xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))
  }
  const done = async () => {
    if (draft.saving) return
    if (!dirty()) return props.close()
    set({ saving: true, failed: false })
    const saved = await props.save(draft.manual ? enabled() : []).catch(() => false)
    if (!saved) return set({ failed: true, saving: false })
    sessionStorage.setItem(key, draft.layout.join(","))
    props.close()
  }
  const copy = (id: string) =>
    navigator.clipboard
      .writeText(id)
      .then(() => {
        set("copied", id)
        clearTimeout(timer)
        timer = setTimeout(() => set("copied", ""), 1400)
      })
      .catch(() => dialog.querySelector("code")?.focus())
  const alias = () => (direct ? props.model : props.model + "-" + draft.selected)
  const rates = () => catalog.prices()
  const fixed = () => rates()?.request_prices_rub?.[alias()]
  const tier = () => rates()?.long_context?.[alias()]
  const prices = () => {
    const long = tier()
    return draft.long && long
      ? [long.input, long.output, long.cache_read, long.cache_write_5m]
      : lamaPrice(rates(), alias())
  }
  const usd = (v?: number | null) =>
    v == null
      ? "—"
      : new Intl.NumberFormat(language.intl(), { style: "currency", currency: "USD", maximumFractionDigits: 8 }).format(
          v,
        )
  const amount = (value: number) =>
    new Intl.NumberFormat(language.intl(), { style: "currency", currency: "RUB", maximumFractionDigits: 4 }).format(
      value,
    )
  const row = () => catalog.health(props.model)
  const status = () => (direct || draft.common ? row() : row()?.providers?.[draft.selected])
  const family = props.model.split("-")[0].replace(/\d+$/, "")
  const modelIcon = icons[family]
  const title = props.model
    .split("-")
    .map((word, i) =>
      i === 0
        ? ({ gpt: "GPT", glm: "GLM", minimax: "MiniMax" }[word] ?? word[0].toUpperCase() + word.slice(1))
        : word[0].toUpperCase() + word.slice(1),
    )
    .join(" ")
    .replace(/^GPT /, "GPT-")
  const brand = () => (modelIcon ? <img class="brand" alt="" src={modelIcon} /> : <RouteIcon name="route" size={28} />)
  const signal = (id: string) => (
    <span class="signal" data-state={props.health(id)}>
      {t(`lama.routes.${props.health(id)}`)}
    </span>
  )
  const copyButton = (id: string) => (
    <button type="button" class="alias" aria-label={t("lama.routes.copy", { id })} onClick={() => copy(id)}>
      <RouteIcon name={draft.copied === id ? "check" : "copy"} />
    </button>
  )
  const durations = [
    ["24h", "lama.routes.day"],
    ["7d", "lama.routes.week"],
    ["30d", "lama.routes.month"],
  ] as const
  return (
    <Portal>
      <dialog
        ref={dialog}
        class="omc-routing"
        aria-labelledby="omc-route-title"
        onCancel={(e) => {
          e.preventDefault()
          if (!draft.saving) props.close()
        }}
        onClick={(e) => {
          if (e.target === dialog && !draft.saving) props.close()
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          {brand()}
          <div>
            <h2 id="omc-route-title" tabindex="-1" autofocus>
              {title}
            </h2>
            <div class="identifier">
              <code>{props.model}</code>
              {copyButton(props.model)}
              <small>{t("lama.routes.common")}</small>
            </div>
          </div>
          <button class="dismiss" aria-label={t("common.close")} disabled={draft.saving} onClick={props.close}>
            <RouteIcon name="close" size={19} />
          </button>
        </header>
        <div class="content" inert={draft.saving}>
          <aside>
            <h3>
              {t("lama.routes.title")}
              <span>
                {t("lama.routes.available", { online: unknown() ? "?" : available().length, total: enabled().length })}
              </span>
            </h3>
            <Show when={multiple}>
              <div class="modes">
                <button
                  aria-pressed={!draft.manual}
                  onClick={() => set({ manual: false, selected: props.ids[0], common: false })}
                >
                  {t("lama.routes.auto")}
                </button>
                <button aria-pressed={draft.manual} onClick={() => set("manual", true)}>
                  {t("lama.routes.manual")}
                </button>
              </div>
            </Show>
            <p class="hint" role="status" classList={{ warning: warn() || (!available().length && !unknown()) }}>
              {hint()}
            </p>
            <ol>
              <For each={order()}>
                {(id, i) => {
                  const pos = () => enabled().indexOf(id)
                  const locked = () => pos() >= 0 && enabled().length === 1
                  return (
                    <li
                      data-state={props.health(id)}
                      classList={{ viewing: draft.selected === id, muted: pos() < 0, dragging: draft.drag === id }}
                      onDragOver={(e) => {
                        if (draft.drag) e.preventDefault()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        move(draft.drag, i())
                        set("drag", "")
                      }}
                    >
                      <div class="top">
                        <Show when={draft.manual}>
                          <button
                            class="grip"
                            draggable="true"
                            aria-label={t("lama.routes.move", { route: label(id) })}
                            onDragStart={(e) => {
                              set("drag", id)
                              e.dataTransfer?.setData("text/plain", id)
                            }}
                            onDragEnd={() => set("drag", "")}
                            onKeyDown={(e) => {
                              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                                e.preventDefault()
                                move(id, i() + (e.key === "ArrowUp" ? -1 : 1))
                              }
                            }}
                          >
                            {pos() >= 0 ? String(pos() + 1).padStart(2, "0") : "·"}
                            <RouteIcon name="grip" />
                          </button>
                        </Show>
                        <button class="inspect" aria-pressed={draft.selected === id} onClick={() => inspect(id)}>
                          <span class="identity">
                            <strong>
                              {label(id)}
                              <Show when={row()?.providers?.[id]?.is_base}>
                                <small class="base">{t("lama.routes.base")}</small>
                              </Show>
                            </strong>
                            <span class="role">
                              {!draft.manual
                                ? multiple
                                  ? t("lama.routes.auto")
                                  : null
                                : pos() < 0
                                  ? t("lama.routes.off")
                                  : pos() === 0
                                    ? t("lama.routes.primary")
                                    : t("lama.routes.backup", { n: pos() })}
                              {signal(id)}
                            </span>
                          </span>
                          <RouteIcon name="next" />
                        </button>
                      </div>
                      <Show when={multiple}>
                        <Show
                          when={draft.manual}
                          fallback={
                            <button
                              class="choose"
                              onClick={() => {
                                set({ manual: true, disabled: [], layout: [id, ...props.ids.filter((x) => x !== id)] })
                                inspect(id)
                              }}
                            >
                              {t("lama.routes.choose")}
                            </button>
                          }
                        >
                          <div class="controls">
                            <button
                              class="bump"
                              disabled={i() === 0}
                              aria-label={t("lama.routes.moveUp", { route: label(id) })}
                              onClick={() => move(id, i() - 1)}
                            >
                              <RouteIcon name="up" />
                            </button>
                            <button
                              class="bump"
                              disabled={i() === order().length - 1}
                              aria-label={t("lama.routes.moveDown", { route: label(id) })}
                              onClick={() => move(id, i() + 1)}
                            >
                              <RouteIcon name="down" />
                            </button>
                            <button
                              class="toggle"
                              role="switch"
                              aria-label={label(id)}
                              aria-checked={pos() >= 0}
                              disabled={locked()}
                              title={locked() ? t("lama.routes.lock") : undefined}
                              onClick={() => toggle(id)}
                            >
                              {t(pos() >= 0 ? "lama.routes.on" : "lama.routes.disabled")}
                              <span />
                            </button>
                          </div>
                        </Show>
                      </Show>
                    </li>
                  )
                }}
              </For>
            </ol>
          </aside>
          <section data-state={props.health(draft.selected)}>
            <button class="back" onClick={() => dialog.querySelector("aside")?.scrollIntoView()}>
              <RouteIcon name="up" />
              {t("lama.routes.back")}
            </button>
            <div class="provider">
              {brand()}
              <div>
                <h3>
                  {label(draft.selected)}
                  {signal(draft.selected)}
                </h3>
                <small>{title}</small>
              </div>
            </div>
            <Show when={!direct}>
              <div class="identifier">
                <code>{alias()}</code>
                <small>{t("lama.routes.alias")}</small>
                {copyButton(alias())}
              </div>
            </Show>
            <Show
              when={fixed() == null}
              fallback={<p class="caption">{t("lama.priceRequest", { price: amount(fixed() ?? 0) })}</p>}
            >
              <p class="caption">{t("lama.routes.unit")}</p>
              <Show when={tier()}>
                {(value) => (
                  <div class="tiers" role="group" aria-label={t("lama.routes.tier")}>
                    <For each={[false, true]}>
                      {(long) => (
                        <button aria-pressed={draft.long === long} onClick={() => set("long", long)}>
                          {t(long ? "lama.routes.long" : "lama.routes.short", {
                            n: value().input_tokens_above.toLocaleString(language.intl()),
                          })}
                        </button>
                      )}
                    </For>
                  </div>
                )}
              </Show>
              <dl class="pricing" aria-live="polite">
                <For
                  each={
                    ["lama.input", "lama.output", "lama.cacheRead", "lama.cacheWrite", "lama.cacheWriteHour"] as const
                  }
                >
                  {(field, i) => (
                    <Show when={i() < 4 || prices()?.[i()] != null}>
                      <div>
                        <dt>{t(field)}</dt>
                        <dd>{usd(prices()?.[i()])}</dd>
                      </div>
                    </Show>
                  )}
                </For>
              </dl>
              <Show when={rates()?.minimum_rub?.[alias()]}>
                {(minimum) => <p>{t("lama.routes.minimum", { amount: amount(minimum()) })}</p>}
              </Show>
            </Show>
            <div class="heading">
              {t("lama.routes.availability", { id: draft.common ? t("lama.routes.common") : label(draft.selected) })}
              <Show when={!direct}>
                <div class="scope">
                  <button aria-pressed={draft.common} onClick={() => set("common", true)}>
                    {t("lama.routes.common")}
                  </button>
                  <button aria-pressed={!draft.common} onClick={() => set("common", false)}>
                    {label(draft.selected)}
                  </button>
                </div>
              </Show>
            </div>
            <div class="periods">
              <For each={durations}>
                {(period) => {
                  const data = () => status()?.history?.[period[0]]
                  const pct = () => data()?.availability_pct
                  return (
                    <div class="period">
                      <span>
                        {t(period[1])} ·{" "}
                        {t("lama.routes.probes", { n: data()?.segments.reduce((n, x) => n + (x.total ?? 0), 0) ?? 0 })}
                      </span>
                      <strong>
                        {pct() == null
                          ? "—"
                          : pct()?.toLocaleString(language.intl(), { maximumFractionDigits: 2 }) + "%"}
                      </strong>
                      <div class="bars">
                        <For each={data()?.segments} fallback={<i />}>
                          {(s) => (
                            <i
                              data-state={s.state}
                              title={
                                s.checked_at && s.up != null && s.total != null
                                  ? new Date(s.checked_at).toLocaleString(language.intl()) +
                                    " · " +
                                    s.up +
                                    "/" +
                                    s.total
                                  : t("lama.routes.unknown")
                              }
                            />
                          )}
                        </For>
                      </div>
                    </div>
                  )
                }}
              </For>
            </div>
            <div class="ttft">
              <RouteIcon name="clock" size={14} />
              {t("lama.routes.token")}
              <strong>
                {status()?.is_up && status()?.ttft_ms != null
                  ? new Intl.NumberFormat(language.intl(), {
                      style: "unit",
                      unit: "second",
                      maximumFractionDigits: 2,
                    }).format((status()?.ttft_ms ?? 0) / 1000)
                  : "—"}
              </strong>
              <Show when={!draft.common}>
                <span class="cache" title={t("lama.routes.cacheHint")}>
                  {t("lama.routes.cache")}
                  <strong>
                    {status()?.cache_read_pct == null
                      ? "—"
                      : status()?.cache_read_pct?.toLocaleString(language.intl(), { maximumFractionDigits: 2 }) + "%"}
                  </strong>
                </span>
              </Show>
            </div>
            <p>
              {status()?.checked_at
                ? t("lama.checked", { time: new Date(status()!.checked_at!).toLocaleString(language.intl()) })
                : t("lama.routes.unknown")}
            </p>
          </section>
        </div>
        <footer>
          <span role="status" classList={{ error: draft.failed }}>
            {t(
              draft.failed
                ? "lama.routes.failed"
                : draft.copied
                  ? "lama.routes.copied"
                  : !multiple
                    ? "lama.routes.single"
                    : props.writable
                      ? "lama.routes.device"
                      : "lama.routes.readonly",
            )}
          </span>
          <button class="done" disabled={draft.saving || (!props.writable && dirty())} onClick={done}>
            {t(draft.saving ? "common.saving" : !dirty() ? "lama.routes.done" : "common.save")}
          </button>
        </footer>
      </dialog>
    </Portal>
  )
}
