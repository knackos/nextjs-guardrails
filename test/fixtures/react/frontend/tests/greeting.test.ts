import { expect, test } from "vitest";
import { greeting } from "../src/greeting";

test("greets by name", () => {
  expect(greeting("Ada")).toBe("Hello, Ada!");
});
