import { describe, expect, it } from "vitest";
import { isOwnUploadPath } from "./relay-upload";

const userId = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const file = "33333333-3333-4333-8333-333333333333.json";

describe("isOwnUploadPath", () => {
  it("accepts an upload in the user's own folder", () => {
    expect(isOwnUploadPath(userId, `${userId}/${file}`)).toBe(true);
    expect(isOwnUploadPath(userId, `${userId.toUpperCase()}/${file}`)).toBe(
      true,
    );
  });

  it("refuses another user's folder", () => {
    expect(isOwnUploadPath(userId, `${other}/${file}`)).toBe(false);
  });

  it("refuses anything that is not <uuid>/<uuid>.json", () => {
    for (const path of [
      "",
      file,
      `${userId}/../${other}/${file}`,
      `${userId}/${file}/x`,
      `${userId}/notes.json`,
      `${userId}/${file.replace(".json", ".txt")}`,
      `/${userId}/${file}`,
      `${userId}//${file}`,
    ]) {
      expect(isOwnUploadPath(userId, path)).toBe(false);
    }
  });
});
