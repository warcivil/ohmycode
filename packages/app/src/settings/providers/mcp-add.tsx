import { createSignal, Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useDialog } from "@opencode/ui/context/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"

export function AddMcpDialog() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const dialog = useDialog()
  const [local, setLocal] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const field = "w-full rounded-md border border-border-base bg-background-base px-3 py-2 text-13-regular"
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    if (busy()) return
    const values = new FormData(event.currentTarget)
    const value = (key: string) => String(values.get(key) ?? "").trim()
    const name = value("name")
    setBusy(true)
    setError("")
    try {
      if ((await sdk.api.mcp.list()).data.some((item) => item.name === name)) {
        setError(language.t("mcp.add.duplicate"))
        return
      }
      const config = local()
        ? { type: "local" as const, command: [value("exe"), ...value("args").split(/\r?\n/).filter(Boolean)] }
        : { type: "remote" as const, url: value("url") }
      await sdk.api.config.update({ addMcp: { name, config } })
      dialog.close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog>
      <DialogHeader>
        <DialogTitleGroup title={language.t("mcp.add.title")} description={language.t("mcp.add.description")} />
      </DialogHeader>
      <DialogBody>
        <form class="flex flex-col gap-3 p-4" onSubmit={submit}>
          <label>
            {language.t("mcp.add.name")}
            <input class={field} name="name" required pattern="[A-Za-z0-9_\-]+" placeholder="my-server" />
          </label>
          <label>
            {language.t("mcp.add.type")}
            <select class={field} onChange={(e) => setLocal(e.currentTarget.value === "local")}>
              <option value="remote">{language.t("mcp.add.remote")}</option>
              <option value="local">{language.t("mcp.add.local")}</option>
            </select>
          </label>
          <Show
            when={local()}
            fallback={
              <label>
                {language.t("mcp.add.url")}
                <input
                  class={field}
                  name="url"
                  type="url"
                  required
                  pattern="https?://.+"
                  placeholder="https://example.com/mcp"
                />
              </label>
            }
          >
            <label>
              {language.t("mcp.add.exe")}
              <input class={field} name="exe" required pattern=".*\S.*" placeholder="node" />
            </label>
            <label>
              {language.t("mcp.add.args")}
              <textarea class={field} name="args" rows={3} />
            </label>
          </Show>
          <Show when={error()}>
            <div role="alert" class="text-text-critical">
              {error()}
            </div>
          </Show>
          <div class="flex justify-end gap-2">
            <Button type="button" disabled={busy()} onClick={() => dialog.close()}>
              {language.t("common.cancel")}
            </Button>
            <Button type="submit" variant="contrast" disabled={busy()}>
              {language.t("mcp.add.title")}
            </Button>
          </div>
        </form>
      </DialogBody>
    </Dialog>
  )
}
