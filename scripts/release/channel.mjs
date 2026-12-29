export function channelVersion(tags, channel) {
  if (!["latest", "next"].includes(channel)) throw new Error("Set RELEASE_VERSION for custom channels");
  const pattern = channel === "latest" ? /^v\d+\.\d+\.\d+$/ : /^v\d+\.\d+\.\d+-next\.\d+$/;
  const tag = tags.find((value) => pattern.test(value));
  if (!tag) throw new Error(`No reachable ${channel} release. Fetch tags and full history or set RELEASE_VERSION.`);
  return tag.slice(1);
}
