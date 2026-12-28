import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const gui = path.join(root, "gui")

function walk(dir) {
  const files = []
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) files.push(...walk(full))
    else files.push(full)
  }
  return files
}

const files = walk(gui)
const scripts = files.filter((file) => file.endsWith(".js"))
for (const file of scripts) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" })
}

const en = JSON.parse(readFileSync(path.join(gui, "locales", "en.json"), "utf8"))
const enKeys = Object.keys(en)
const placeholders = (text) => [...String(text).matchAll(/\{\{[^}]+\}\}/g)].map((match) => match[0]).sort()
for (const name of ["es", "vi"]) {
  const catalog = JSON.parse(readFileSync(path.join(gui, "locales", `${name}.json`), "utf8"))
  const keys = Object.keys(catalog)
  const missing = enKeys.filter((key) => !(key in catalog))
  const extra = keys.filter((key) => !(key in en))
  const outOfOrder = JSON.stringify(keys) !== JSON.stringify(enKeys)
  const differentPlaceholders = enKeys.filter(
    (key) =>
      key in catalog &&
      JSON.stringify(placeholders(en[key])) !== JSON.stringify(placeholders(catalog[key]))
  )
  if (missing.length > 0 || extra.length > 0 || outOfOrder || differentPlaceholders.length > 0) {
    console.error(`GUI locale catalog ${name} differs from en`, {
      missing,
      extra,
      outOfOrder,
      differentPlaceholders,
    })
    process.exit(1)
  }
}

const manifest = readFileSync(path.join(gui, "plugin.toml"), "utf8")
for (const required of ['id = "opencode-handsfree"', 'entry = "init.js"', 'app = "app.js"']) {
  if (!manifest.includes(required)) {
    console.error(`plugin.toml is missing ${required}`)
    process.exit(1)
  }
}

console.log(`gui checks passed (${scripts.length} scripts, ${enKeys.length} locale keys)`)
