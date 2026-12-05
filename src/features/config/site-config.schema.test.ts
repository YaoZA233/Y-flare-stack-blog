import { describe, expect, it } from "vitest";
import { createNeteasePlaylistIdFormSchema } from "./site-config.schema";
import { m } from "@/paraglide/messages";

const schema = createNeteasePlaylistIdFormSchema(m);

describe("site music playlist form", () => {
  it("accepts a numeric playlist ID", () => {
    expect(schema.parse("7368197244")).toBe("7368197244");
  });

  it("extracts the ID from a Netease playlist link", () => {
    expect(schema.parse("https://music.163.com/#/playlist?id=7368197244")).toBe(
      "7368197244",
    );
  });

  it("rejects links that are not valid Netease playlist URLs", () => {
    expect(
      schema.safeParse("https://example.com/playlist?id=7368197244").success,
    ).toBe(false);
  });
});
