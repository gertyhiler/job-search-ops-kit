import { expect, it } from "vitest";
import { resumeToTypst } from "../packages/resume/src/typst-template.ts";
import { resumeThemeSchema } from "@job-search/core";
import type { Resume } from "@job-search/contracts";
const render = (projects: boolean, skills: boolean) =>
  resumeToTypst(
    {
      basics: { name: "Example", location: {}, profiles: [] },
      work: [],
      education: [],
      languages: [],
      projects: projects
        ? [{ name: "Shop", description: "10% #growth", highlights: [] }]
        : [],
      skills: skills ? [{ name: "Languages", keywords: ["TypeScript"] }] : [],
    } as Resume,
    resumeThemeSchema.parse({}),
  );
it("places impact before skills with escaped project text", () => {
  const source = render(true, true);
  expect(source).toContain("10% \\#growth");
  expect(source).toMatch(/Selected impact[\s\S]*#pagebreak\(\)[\s\S]*Skills/);
});
it("skips page breaks when either section is empty", () => {
  expect(render(false, true)).not.toContain("#pagebreak");
  expect(render(true, false)).not.toContain("#pagebreak");
});
