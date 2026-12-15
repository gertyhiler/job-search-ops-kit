// Public previews only. This command has no connection to the apply queue.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const decode = (s) =>
  s
    .replace(/&#(\d{1,7});/g, (raw, n) =>
      Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : raw,
    )
    .replace(
      /&(amp|quot|lt|gt|nbsp|#39|#x27);/g,
      (_, k) =>
        ({
          amp: "&",
          quot: '"',
          lt: "<",
          gt: ">",
          nbsp: " ",
          "#39": "'",
          "#x27": "'",
        })[k],
    );
export function parse(html) {
  const posts = [];
  for (const part of html.split('data-post="').slice(1)) {
    const id = part.match(/^([\w]+\/\d+)"/)?.[1];
    const date = part.match(/datetime="([^"]+)"/)?.[1];
    if (!id || !Number.isFinite(Date.parse(date))) continue;
    const body =
      part.match(/js-message_text[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";
    const text = decode(
      body.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, ""),
    )
      .replace(/\s+/g, " ")
      .trim();
    const links = [...body.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) =>
      decode(m[1]),
    );
    posts.push({ id, date, text, links });
  }
  return posts;
}
async function collect(channel, since) {
  let query = "";
  const posts = new Map();
  for (let page = 0; page < 36; page++) {
    const { stdout } = await promisify(execFile)(
      "curl",
      [
        "-fsS",
        "--max-time",
        "15",
        "--retry-all-errors",
        "--retry",
        "1",
        "--retry-max-time",
        "20",
        "https://t.me/s/" + channel + query,
      ],
      { maxBuffer: 4000000 },
    );
    const rows = parse(stdout);
    if (!rows.length)
      return { posts: [...posts.values()], status: "no preview" };
    for (const p of rows) if (Date.parse(p.date) >= since) posts.set(p.id, p);
    const before = stdout.match(/data-before="(\d+)"/)?.[1];
    if (!before || rows.some((p) => Date.parse(p.date) < since))
      return { posts: [...posts.values()], status: "ok" };
    if (query === "?before=" + before) break;
    query = "?before=" + before;
  }
  return { posts: [...posts.values()], status: "partial" };
}
export function prioritize(matches, list) {
  const groups = list
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("|"));
  for (const m of matches) {
    const t = m.text.toLowerCase();
    m.companies = groups
      .filter((g) =>
        g.some((alias) => alias && t.includes(alias.toLowerCase())),
      )
      .map((g) => g[0]);
    if (m.companies.length) m.score += 4;
  }
  return matches.sort((a, b) => b.score - a.score);
}
async function run(source, targets) {
  const channels = [
    ...new Set(
      [
        ...(await readFile(source, "utf8")).matchAll(
          /^https:\/\/t\.me\/(\w+)\s/gm,
        ),
      ].map((m) => m[1].toLowerCase()),
    ),
  ];
  if (!channels.length) throw Error("Empty channel list");
  const dir = ".cache/tg-jobs";
  await mkdir(dir, { recursive: true });
  const start = Date.now();
  const queue = [...channels],
    stats = {},
    all = [];
  async function worker() {
    while (queue.length) {
      const c = queue.shift();
      try {
        const { posts, status } = await collect(c, start - 48 * 3600000);
        stats[c] = { status, count: posts.length };
        all.push(...posts);
      } catch (e) {
        stats[c] = { status: "error", code: e.code };
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  const old = await readFile(dir + "/latest.json", "utf8")
    .then(JSON.parse)
    .catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return { seen: {} };
    });
  const result = rank(all, old.seen, start);
  if (targets) prioritize(result.matches, await readFile(targets, "utf8"));
  const output = { start, stats, ...result };
  await writeFile(dir + "/latest.tmp", JSON.stringify(output, null, 2));
  await rename(dir + "/latest.tmp", dir + "/latest.json");
  console.log({
    channels: channels.length,
    ok: Object.values(stats).filter((x) => x.status === "ok").length,
    posts: all.length,
    matched: result.matches.length,
    fresh: result.matches.filter((x) => x.fresh).length,
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run(process.argv[2], process.argv[3]);

export function rank(posts, previous = {}, now = Date.now()) {
  const seen = Object.fromEntries(
    Object.entries(previous).filter(([, t]) => now - t < 30 * 86400000),
  );
  const matches = [],
    byKey = new Map();
  for (const p of [...posts].sort(
    (a, b) => Date.parse(a.date) - Date.parse(b.date),
  )) {
    const t = p.text.toLowerCase(),
      head = t.slice(0, 260);
    if (
      !/full[ -]?stack|фул[л]?[ -]?ст[эе]к|product engineer|node[ ._]?js|nest[ .]?js|react|next[ .]?js/.test(
        t,
      )
    )
      continue;
    if (
      /#(?:resume|cv\b|резюме)|ищу (?:работу|проект)|открыт к предложениям|лучшие резюме|^.{0,6}резюме |о себе.{0,30}лет|резюме (?:за|senior|middle)|looking for (?:a )?(?:job|work)|#ищуработу/.test(
        head,
      )
    )
      continue;
    if (
      /qa[ -]?(?:full|engineer)|full[ -]?stack[ -]?qa|тестировщик|#qa\b/.test(
        head,
      )
    )
      continue;
    let score = 0;
    if (
      /#гибрид|#офис|react native|подборка|требуемые языки: 🇬🇧(?! 🇷🇺)/.test(
        head,
      )
    )
      score -= 6;
    if (/требуемые языки: 🇷🇺/.test(head)) score += 2;
    if (/full[ -]?stack|фулл?[ -]?ст[эе]к|product engineer/.test(head))
      score += 6;
    if (/node[ ._]?js|nest[ .]?js/.test(t)) score += 4;
    if (/react|next[ .]?js/.test(t)) score += 2;
    if (/удал[её]н|remote|worldwide/.test(t)) score += 2;
    if (
      /маркетплейс|marketplace|e-?commerce|игров|gaming|плат[её]ж|payment|стартап|startup/.test(
        t,
      )
    )
      score += 3;
    if (/serbia|серби|русскоязыч/.test(t)) score += 3;
    if (
      /fluent english|english.{0,12}(?:b2|c1)|английск.{0,16}[bc][12]|junior|стаж[её]р/.test(
        t,
      )
    )
      score -= 5;
    const hh = p.links.join(" ").match(/\bhh\.ru\/vacancy\/(\d+)/)?.[1];
    const targets = p.links.filter((l) =>
      /^https?:\/\/(?:jobs\.(?:lever\.co|ashbyhq\.com)|career\.habr\.com|apply\.workable\.com)\//i.test(
        l,
      ),
    );
    const key =
      targets.length === 1
        ? targets[0].split("?")[0]
        : hh
          ? "hh-" + hh
          : createHash("sha256")
              .update(
                t.replace(/#[\wа-яё]+/gu, "").replace(/[^a-zа-яё0-9]/gu, ""),
              )
              .digest("hex");
    if (byKey.has(key)) {
      byKey.get(key).copies.push(p.id);
      continue;
    }
    const item = { ...p, score, key, copies: [], fresh: !seen[key] };
    byKey.set(key, item);
    matches.push(item);
    seen[key] = now;
  }
  return { seen, matches: matches.sort((a, b) => b.score - a.score) };
}
