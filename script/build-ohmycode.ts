import { $ } from "bun"
import { join } from "node:path"
import { createRequire } from "node:module"
import { desktopVersion } from "./ohmycode-version"
import { getCurrentCli } from "../packages/desktop/scripts/utils"

const root = join(import.meta.dirname, "..")
process.chdir(root)
const buildChannel = Bun.env.OHMYCODE_BUILD_CHANNEL === "prod" ? "prod" : "dev"
process.env.OPENCODE_VERSION = desktopVersion
process.env.OPENCODE_CHANNEL = buildChannel
process.env.NODE_OPTIONS ??= "--max-old-space-size=6144"
const electronInstall = createRequire(join(root, "packages/desktop/package.json")).resolve("electron/install.js")
await $`node ${electronInstall}`
await $`bun run --cwd packages/app build`
const cli = getCurrentCli().package.replace("@opencode/", "")
const cached = join(root, "packages/cli/dist", cli)
const reuse =
  process.platform === "win32" &&
  buildChannel === "prod" &&
  Bun.env.OHMYCODE_CLI_CACHE_HIT === "true" &&
  Bun.file(join(cached, "bin/opencode.exe")).size > 0 &&
  Bun.file(join(cached, "package.json")).size > 0

if (!reuse) {
  const target = cli.replace("cli-", "opencode-")
  await $`bun packages/cli/script/build.ts --target=${target} --skip-install --skip-web-ui`
}
process.env.OPENCODE_CLI_DIST = join(root, "packages/cli/dist")
await $`bun run --cwd packages/desktop build`
console.log("OhMyCode ready. Run ./start-ohmycode.sh")
