import { expect, test } from "vitest";
import { greeting } from "../lib/greeting";

test("greets by name", () => {
  expect(greeting("Ada")).toBe("Hello, Ada!");
});
