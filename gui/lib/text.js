// Pure text helpers: Markdown cleanup and speech chunking.
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " "
};
const TABLE_SEPARATOR = /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/;
const RULE = /^([-*_=])(?:[ \t]*\1){2,}$/;
const BLOCK_START = /^(?:#{1,6}[ \t]+|>[ \t]*|[-*+][ \t]+|\d+[.)][ \t]+)/;
const TERMINAL = /[.!?…:;,]$/;
function tableRow(line) {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()).filter(Boolean);
  return cells.length > 0 ? `${cells.join(", ")};` : "";
}
function readableTables(text) {
  const lines = text.split("\n");
  const out = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (TABLE_SEPARATOR.test(line) && out.length > 0 && out[out.length - 1].includes("|")) {
      out[out.length - 1] = tableRow(out[out.length - 1]);
      while (index + 1 < lines.length && lines[index + 1].includes("|")) {
        index++;
        out.push(tableRow(lines[index]));
      }
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}
function blocks(text) {
  const out = [];
  let current = "";
  const flush = () => {
    const value = current.trim();
    if (value) out.push(value);
    current = "";
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || RULE.test(line)) {
      flush();
      continue;
    }
    if (BLOCK_START.test(line)) flush();
    const bare = line.replace(/\\$/, "");
    current = current ? `${current} ${bare}` : bare;
  }
  flush();
  return out;
}
function readableUrl(value) {
  return value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^mailto:/i, "").replace(/[?#].*$/, "").replace(/[.,;:!?]+$/, "").replace(/\./g, " punto ").replace(/\//g, " barra ").replace(/@/g, " arroba ").replace(/-/g, " guion ").replace(/_/g, " guion bajo ").replace(/\s+/g, " ").trim();
}
function collectLabels(text) {
  const labels = /* @__PURE__ */ new Set();
  for (const match of text.matchAll(/^[ \t]{0,3}\[([^\]]+)\]:[ \t]*\S+/gm)) labels.add(match[1]);
  return labels;
}
function speakable(block, labels) {
  let text = block;
  text = text.replace(/`([^`\n]*)`/g, (_, code) => ` ${code} `);
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/!\[[^\]]*\]\[[^\]]*\]/g, " ");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1");
  text = text.replace(
    /\[([^\]^]+)\](?![([])/g,
    (whole, label) => labels.has(label) ? label : whole
  );
  text = text.replace(/^[ \t]{0,3}[-*+][ \t]+\[[ xX]\][ \t]*/, "");
  text = text.replace(/^[ \t]{0,3}(?:>[ \t]*)+/, "");
  text = text.replace(/^[ \t]{0,3}(?:#{1,6}|[-*+]|\d+[.)])[ \t]+/, "");
  text = text.replace(/\$\$[\s\S]*?\$\$/g, " ");
  text = text.replace(
    /\$([^$\n]+)\$/g,
    (whole, body) => /[=^_\\{}]/.test(body) ? " " : whole
  );
  text = text.replace(/~~([^~]+)~~/g, "$1");
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, "$1");
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "$1");
  text = text.replace(/:[a-z0-9_+-]+:/g, " ");
  text = text.replace(/\[\^[^\]]+\]/g, " ");
  text = text.replace(/<([^\s<>@]+@[^\s<>]+)>/g, (_, mail) => ` ${readableUrl(mail)} `);
  text = text.replace(
    /<(?:https?:\/\/|mailto:)[^>]*>/g,
    (whole) => ` ${readableUrl(whole.slice(1, -1))} `
  );
  text = text.replace(/\b(?:https?:\/\/|www\.)[^\s<>()]+/g, (url) => readableUrl(url));
  text = text.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, (mail) => readableUrl(mail));
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name) => ENTITIES[name] ?? " ");
  text = text.replace(/[[\]]/g, " ");
  text = text.replace(/[ \t]+([.,;:!?…%])/g, "$1");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return "";
  return TERMINAL.test(text) ? text : `${text}.`;
}
function plainText(markdown) {
  const labels = collectLabels(markdown);
  let text = markdown;
  text = text.replace(/```[\s\S]*?```/g, "\n");
  text = text.replace(/~~~[\s\S]*?~~~/g, "\n");
  text = text.replace(/^(?: {4,}|\t+)(?![ \t]*(?:[-*+]|\d+[.)])[ \t]).*$/gm, "");
  text = text.replace(/^[ \t]{0,3}\[[^\]]+\]:[ \t]*\S+.*$/gm, "");
  text = text.replace(/^[ \t]{0,3}\[\^[^\]]+\]:.*$/gm, "");
  return blocks(readableTables(text)).map((block) => speakable(block, labels)).filter(Boolean).join(" ");
}
function chunk(text, max) {
  const parts = [];
  let current = "";
  const push = (value) => {
    const trimmed = value.trim();
    if (trimmed) parts.push(trimmed);
  };
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if (!sentence) continue;
    if (sentence.length > max) {
      push(current);
      current = "";
      for (const piece of splitLong(sentence, max)) push(piece);
      continue;
    }
    if (current && current.length + 1 + sentence.length > max) {
      push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  push(current);
  return parts;
}
function splitLong(text, max) {
  const pieces = [];
  let current = "";
  for (const word of text.split(/\s+/)) {
    if (current && current.length + 1 + word.length > max) {
      pieces.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

module.exports = { plainText, chunk };
