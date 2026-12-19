import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const gui = path.join(root, "gui")

function findOnPath(name) {
  const pathEnv = process.env.PATH || ""
  const extensions = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""]
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

function findDesktop() {
  if (process.env.OPENCODE_DESKTOP_BIN) return process.env.OPENCODE_DESKTOP_BIN
  const onPath = findOnPath("opencode-desktop")
  if (onPath) return onPath
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA
    if (local) {
      const installed = path.join(
        local,
        "Programs",
        "ai.opencode.desktop",
        "opencode-desktop.exe"
      )
      if (existsSync(installed)) return installed
    }
  }
  return undefined
}

const desktop = findDesktop()
if (!desktop) {
  console.error(
    "Could not find opencode-desktop. Install OpenCode Desktop 2.6.4+ or set OPENCODE_DESKTOP_BIN."
  )
  process.exit(1)
}

const args = ["--plugin-dir", gui, "--plugin-hot", ...process.argv.slice(2)]
console.log(`Launching ${desktop} ${args.join(" ")}`)
const child = spawn(desktop, args, { stdio: "inherit" })
child.on("error", (error) => {
  console.error(`Could not launch OpenCode Desktop: ${error.message}`)
  process.exitCode = 1
})
child.on("exit", (code) => {
  process.exitCode = code ?? 0
})
