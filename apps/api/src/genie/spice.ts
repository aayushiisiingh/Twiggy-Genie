// Parse each heat phrase once, consuming its negation before looking for
// another preference. In particular, "spicy, no peanuts" is still spicy.
const heat = /^(?:spicy|spices?|t(?:ee|i)kh(?:a|i|e|aa)|तीख[ाीे])$/u;
const negation =
  /^(?:not|non|no|without|avoid|zero|nahi+n?|nai|नहीं|नही|बिना|मत)$/u;
const lesser = /^(?:less|kam|कम)$/u;
const emphasis = /^(?:too|very|extra|zyada|बहुत|ज्यादा|ज़्यादा)$/u;
export type SpicePreference = "none" | "mild" | "less" | "spicy" | "conflict";

export function spicePreference(text: string): SpicePreference | undefined {
  const words =
    text
      .toLowerCase()
      .replace(
        /\bnot at all\b|\b(?:don't|don’t|do not) want(?: anything)?\b/g,
        "not",
      )
      .match(/[\p{L}\p{M}]+|[,;.!?।]/gu) ?? [];
  const requests = new Set<SpicePreference>();
  for (const [i, word] of words.entries()) {
    const before = words[i - 1] ?? "";
    const after = words[i + 1] ?? "";
    const suffix = /^(?:bilkul|बिल्कुल|बिलकुल)$/.test(after)
      ? (words[i + 2] ?? "")
      : after;
    const negatedAfter = /^(?:nahi+n?|nai|नहीं|नही|मत|free)$/.test(suffix);
    if (/^(?:mild|milder|halka|हल्का)$/.test(word)) {
      if (negation.test(before) || negatedAfter) return "conflict";
      requests.add(word === "milder" ? "less" : "mild");
    } else if (heat.test(word)) {
      if (
        emphasis.test(before) &&
        (negation.test(words[i - 2] ?? "") || negatedAfter)
      )
        requests.add("mild");
      else if (negation.test(before) || negatedAfter) requests.add("none");
      else if (lesser.test(before) || lesser.test(after)) requests.add("less");
      else if (!/^spices?$/.test(word)) requests.add("spicy");
    } else if (word === "nonspicy") requests.add("none");
  }
  if (requests.has("spicy")) return requests.size > 1 ? "conflict" : "spicy";
  if (requests.has("none")) return "none";
  if (requests.has("less")) return "less";
  if (requests.has("mild")) return "mild";
}
