import assert from "node:assert/strict";
import {
  chooseListRenderMode,
  fingerprintListPayload,
  listStructureKey,
} from "../listPayload";
import type { SessionListPayload } from "../types";

const base = (): SessionListPayload => ({
  query: "",
  scrollTop: 0,
  strings: {
    empty: "e",
    emptySearch: "es",
    more: "m",
    pin: "p",
    unpin: "u",
    archive: "a",
    unarchive: "ua",
  },
  groups: [
    {
      id: "today",
      label: "Today",
      count: 1,
      collapsible: false,
      collapsed: false,
      visibleCount: 5,
      hasMore: false,
      sessions: [
        {
          sessionId: "abc",
          title: "Hello",
          relativeTime: "1m",
          runStatus: "done",
          pinned: false,
          archived: false,
        },
      ],
    },
  ],
});

const a = base();
const b = base();
b.scrollTop = 999;
assert.equal(fingerprintListPayload(a), fingerprintListPayload(b), "scrollTop ignored");

const c = base();
c.groups[0]!.sessions[0]!.relativeTime = "2m";
assert.notEqual(fingerprintListPayload(a), fingerprintListPayload(c), "time change posts");
assert.equal(listStructureKey(a), listStructureKey(c), "time change keeps structure");

const d = base();
d.groups[0]!.sessions[0]!.sessionId = "xyz";
assert.notEqual(listStructureKey(a), listStructureKey(d), "id change breaks structure");

const keyA = listStructureKey(a);
const keyC = listStructureKey(c);
assert.equal(chooseListRenderMode(keyA, keyC, true), "patch", "field-only → patch");
assert.equal(chooseListRenderMode(keyA, listStructureKey(d), true), "rebuild", "id change → rebuild");
assert.equal(chooseListRenderMode("", keyA, false), "rebuild", "no mount → rebuild");
assert.equal(
  chooseListRenderMode("empty:", "empty:", true),
  "rebuild",
  "empty stays rebuild",
);

console.log("listPayload.demo: ok");
