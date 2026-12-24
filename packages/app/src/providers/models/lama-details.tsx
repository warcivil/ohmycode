import { For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useLamaAccount } from "./lama-account"
import { useLamaCatalog } from "./lama-catalog"
import { lamaPrice } from "./lama-rates"

export function LamaStatusDot(props: { model: string; provider?: string }) {
  const catalog = useLamaCatalog()
  const language = useLanguage()
  const state = () => catalog?.state(props.model) ?? "unknown"

  const color = () =>
    ({
      up: "var(--icon-success-base)",
      slow: "var(--icon-warning-base)",
      down: "var(--icon-critical-base)",
      unknown: "var(--icon-weak-base)",
    })[state()]

  const label = () => {
    const status = language.t(`lama.status.${state()}`)
    const checked = catalog?.health(props.model)?.checked_at
    const date = checked ? new Date(checked) : undefined

    return date && Number.isFinite(date.getTime())
      ? `${status} · ${language.t("lama.checked", { time: date.toLocaleString(language.intl()) })}`
      : status
  }

  return (
    <Show when={props.provider === "ohmylama"}>
      <span
        role="img"
        aria-label={label()}
        title={label()}
        class="inline-block size-2 shrink-0 rounded-full"
        style={{ "background-color": color() }}
      />
    </Show>
  )
}

export function LamaPrices(props: { model: string; provider?: string; detailed?: boolean }) {
  const catalog = useLamaCatalog()
  const language = useLanguage()
  const account = useLamaAccount(() => props.provider === "ohmylama")
  const fixed = () => catalog?.prices()?.request_prices_rub?.[props.model]

  const primary = () => {
    const data = account.data
    const id = data?.status === "ready" ? data.desktop_routes?.[props.model]?.[0] : undefined
    return id && catalog?.ids(props.model).includes(id) ? id : undefined
  }

  const prices = () => {
    const data = account.data

    const route = primary()
    if (route) return lamaPrice(catalog?.prices(), props.model + "-" + route)

    return (
      (!account.isError && data?.status === "ready" ? data.desktop_prices?.[props.model] : undefined) ??
      lamaPrice(catalog?.prices(), props.model)
    )
  }

  const placeholder = () =>
    catalog?.pricesLoading() || account.isLoading ? language.t("common.loading") : language.t("lama.pricesUnavailable")

  const usd = (value: number) =>
    new Intl.NumberFormat(language.intl(), { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(
      value,
    )

  const money = (value: number) => {
    const rate = catalog?.prices()?.usd_rub_rate

    return (
      usd(value) +
      (rate
        ? ` ≈ ${new Intl.NumberFormat(language.intl(), { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(value * rate)}`
        : "")
    )
  }

  const fields = ["lama.input", "lama.output", "lama.cacheRead", "lama.cacheWrite", "lama.cacheWriteHour"] as const

  return (
    <Show when={props.provider === "ohmylama"}>
      <div class="text-[12px] leading-4 text-v2-text-text-muted whitespace-normal">
        <Show
          when={fixed() == null}
          fallback={language.t("lama.priceRequest", {
            price: new Intl.NumberFormat(language.intl(), { style: "currency", currency: "RUB" }).format(fixed() ?? 0),
          })}
        >
          <Show when={primary()}>{(id) => language.t("lama.routes.route", { n: id().slice(1) }) + " · "}</Show>
          <Show when={prices()} fallback={placeholder()}>
            {(price) => (
              <Show
                when={props.detailed}
                fallback={language.t("lama.priceSummary", { input: usd(price()[0]), output: usd(price()[1]) })}
              >
                <div class="flex flex-col gap-1 border-t border-v2-border-border-muted pt-2 mt-1">
                  <span>{language.t("lama.priceUnit")}</span>
                  <For
                    each={fields.flatMap((key, index) => {
                      const amount = price()[index]

                      return amount == null ? [] : [{ key, amount }]
                    })}
                  >
                    {(field) => (
                      <div class="flex justify-between gap-3">
                        <span>{language.t(field.key)}</span>
                        <span class="text-right">{money(field.amount)}</span>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            )}
          </Show>
        </Show>
      </div>
    </Show>
  )
}
