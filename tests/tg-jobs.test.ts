import { expect, it } from "vitest";
import { parse, rank } from "../scripts/tg-jobs.mjs";

const post = {
  id: "demo/1",
  date: "2026-12-15T10:00:00Z",
  text: "Senior Fullstack React Node.js remote",
  links: [],
};
it("extracts dates, text and apply links from public previews", () => {
  const html =
    '<div data-post="demo/1"><div class="tgme_widget_message_text js-message_text" dir="auto"><b>A &amp; B</b><br/><a href="https://hh.ru/vacancy/123">React</a></div><time datetime="' +
    post.date +
    '"></time></div>';
  expect(parse(html)).toEqual([
    { ...post, text: "A & B React", links: ["https://hh.ru/vacancy/123"] },
  ]);
  expect(parse("<title>Telegram: View</title>")).toEqual([]);
});
it("drops resumes and QA and prioritizes fullstack", () => {
  const rows = [
    "#resume React",
    "Fullstack QA Engineer",
    "React developer",
    post.text,
  ].map((text, i) => ({ ...post, id: "test/" + i, text }));
  expect(rank(rows).matches.map((x) => x.text)).toEqual([
    post.text,
    "React developer",
  ]);
});
it("groups reposts across channels and suppresses repeat notifications for 30 days", () => {
  const a = rank([
    post,
    { ...post, id: "second/2", text: "#remote " + post.text },
  ]);
  expect(a.matches[0].copies).toEqual(["second/2"]);
  expect(rank([post], a.seen).matches[0].fresh).toBe(false);
  expect(
    rank([post], a.seen, Date.now() + 31 * 86400000).matches[0].fresh,
  ).toBe(true);
});
it("recognizes the same HH link behind different ads", () => {
  const links = ["https://spb.hh.ru/vacancy/123?test"];
  expect(
    rank([
      { ...post, links },
      { ...post, id: "other/2", text: "React", links },
    ]).matches,
  ).toHaveLength(1);
});
it("matches target aliases and decodes Telegram currency entities", async () => {
  const { prioritize } = await import("../scripts/tg-jobs.mjs");
  const html =
    '<div data-post="demo/1"><div class="js-message_text">Node.js Shop.A &#036;5000</div><time datetime="' +
    post.date +
    '"></time></div>';
  const [item] = prioritize(
    rank(parse(html)).matches,
    "# Category\nExample|shop.a\n",
  );
  expect(item.companies).toEqual(["Example"]);
  expect(item.text).toContain("$5000");
});
