import assert from "node:assert/strict";
import test from "node:test";
import { channelVersion } from "./channel.mjs";

void test("pick the first matching release in descending Git version order", () => {
  const tags = ["v3.0.0-rc.1", "v3.0.0-next.10", "v3.0.0-next.4", "v2.3.2", "v2.2.0"];
  assert.equal(channelVersion(tags, "latest"), "2.3.2");
  assert.equal(channelVersion(tags, "next"), "3.0.0-next.10");
  assert.throws(() => channelVersion(["v2.3.2"], "next"), /No reachable/);
  assert.throws(() => channelVersion([], "latest"), /No reachable/);
  assert.throws(() => channelVersion(tags, "dev"), /RELEASE_VERSION/);
});
