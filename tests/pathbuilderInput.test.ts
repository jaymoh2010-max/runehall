import { describe, expect, it } from "vitest";
import { extractPathbuilderBuild } from "../src/server/pathbuilderInput";

describe("Pathbuilder import input", () => {
  const build = { name: "Pasted Hero", class: "Fighter", level: 1 };

  it("reads the standard Pathbuilder export", () => {
    expect(extractPathbuilderBuild({ success: true, build })).toEqual(build);
  });

  it("reads pasted JSON strings and double-encoded exports", () => {
    expect(extractPathbuilderBuild(JSON.stringify({ success: true, build }))).toEqual(build);
    expect(
      extractPathbuilderBuild(JSON.stringify(JSON.stringify({ success: true, build })))
    ).toEqual(build);
  });

  it("reads a build string and a raw build object", () => {
    expect(extractPathbuilderBuild({ build: JSON.stringify(build) })).toEqual(build);
    expect(extractPathbuilderBuild(build)).toEqual(build);
  });

  it("rejects unrelated JSON", () => {
    expect(extractPathbuilderBuild({ success: false })).toBeNull();
    expect(extractPathbuilderBuild({ data: build })).toBeNull();
    expect(extractPathbuilderBuild("{not json")).toBeNull();
    expect(extractPathbuilderBuild(null)).toBeNull();
  });
});
