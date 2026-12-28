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

const localeDir = path.join(gui, "locales")
const localeFiles = readdirSync(localeDir)
  .filter((name) => name.endsWith(".json"))
  .sort()
const invalidLocaleFile = localeFiles.find(
  (name) => !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\.json$/.test(name)
)
if (invalidLocaleFile) {
  console.error(`GUI locale file name is not a language code: ${invalidLocaleFile}`)
  process.exit(1)
}
if (!localeFiles.includes("en.json")) {
  console.error("GUI locale catalog en.json is missing")
  process.exit(1)
}
const localeNames = localeFiles.filter((name) => name !== "en.json").map((name) => name.slice(0, -5))

const en = JSON.parse(readFileSync(path.join(localeDir, "en.json"), "utf8"))
const enKeys = Object.keys(en)
const placeholders = (text) => [...String(text).matchAll(/\{\{[^}]+\}\}/g)].map((match) => match[0]).sort()
for (const name of localeNames) {
  const catalog = JSON.parse(readFileSync(path.join(localeDir, `${name}.json`), "utf8"))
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

console.log(`gui checks passed (${scripts.length} scripts, ${localeNames.length + 1} locales, ${enKeys.length} locale keys)`)
