import { readFile, writeFile } from "node:fs/promises"

const args = process.argv.slice(2)
const rest = []
let output
let hasOutput = false

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === "--output" || arg === "-o") {
    hasOutput = true
    output = args[index + 1]
    index += 1
    continue
  }
  rest.push(arg)
}

const requested = rest[0] ?? ""
const version = requested.replace(/^v/, "")

if (!/^\d+\.\d+\.\d+$/.test(version) || (hasOutput && !output)) {
  console.error("Usage: node scripts/release-notes.mjs <version> [--output <file>]")
  process.exit(2)
}

const changelog = await readFile(new URL("../CHANGELOG.md", import.meta.url), "utf8")
const lines = changelog.split(/\r?\n/)
const heading = `## [${version}]`
const start = lines.findIndex((line) => line.startsWith(heading))

if (start === -1) {
  console.error(`CHANGELOG.md has no section for ${version}`)
  process.exit(1)
}

let end = start + 1
while (end < lines.length && !lines[end].startsWith("## ")) end += 1

const body = lines.slice(start + 1, end).join("\n").trim()

if (!body) {
  console.error(`The ${version} section is empty`)
  process.exit(1)
}

if (output) {
  await writeFile(output, `${body}\n`, "utf8")
} else {
  process.stdout.write(`${body}\n`)
}
