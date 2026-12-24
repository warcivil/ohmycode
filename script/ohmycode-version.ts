import { version } from "../package.json"

// The desktop has its own release number even when a UI-only release reuses the previous CLI.
export const desktopVersion = Bun.env.OHMYCODE_BUILD_VERSION ?? `${version}-ohmycode.40`
