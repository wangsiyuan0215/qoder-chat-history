import assert from "node:assert/strict";
import { assignTimeBucket } from "../timeBuckets";

const now = new Date(2026, 11, 11, 15, 0, 0); // local Dec 11 2026
assert.equal(assignTimeBucket(new Date(2026, 11, 11, 9, 0, 0), now), "today");
assert.equal(assignTimeBucket(new Date(2026, 11, 10, 12, 0, 0), now), "yesterday");
assert.equal(assignTimeBucket(new Date(2026, 11, 9, 12, 0, 0), now), "past7Days");
assert.equal(assignTimeBucket(new Date(2026, 11, 5, 0, 0, 0), now), "past7Days");
assert.equal(assignTimeBucket(new Date(2026, 11, 4, 23, 59, 0), now), "past30Days");
assert.equal(assignTimeBucket(new Date(2026, 10, 1, 0, 0, 0), now), "older");
console.log("timeBuckets.demo: ok");
