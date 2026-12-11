import { resolvePreservedNavId } from "./navAnchor";

const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

const ids = new Set(["more:today", "session:a", "session:b"]);
const has = (id: string) => ids.has(id);
const lastIn = (groupId: string) =>
  groupId === "today" ? "session:b" : "";

assert(
  resolvePreservedNavId("more:today", has, lastIn) === "more:today",
  "keep more while it exists",
);

ids.delete("more:today");
assert(
  resolvePreservedNavId("more:today", has, lastIn) === "session:b",
  "more gone → last session in group",
);

assert(
  resolvePreservedNavId("session:missing", has, lastIn) === "",
  "unknown session clears",
);

assert(resolvePreservedNavId("", has, lastIn) === "", "empty stays empty");

console.log("navAnchor.demo: ok");
