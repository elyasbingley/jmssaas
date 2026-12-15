// Use a fixed vocabulary. Raw invoice lines and private notes stay inside JMS.
const topics = [
  [/repoint|re-point|ridge cap/i, "ridge capping and pointing"],
  [/roof tile|tiled roof|broken tile|cracked tile/i, "roof tiles"],
  [/gutter|downpipe/i, "gutters and downpipes"],
  [/flashings?\b/i, "roof flashing"],
  [/roof inspection|inspect.{0,12}roof/i, "roof inspection"],
  [/roof leak|leaking roof/i, "roof leak investigation"],
  [/blocked drain|drain clearing/i, "blocked drains"],
  [/hot water/i, "hot water systems"],
] as const;

export function suggest(suburb: string, lines: string[], notes: string[]) {
  const matches = (rows: string[]) => topics.filter(([re]) => rows.some(row => re.test(row))).map(([, label]) => label);
  const invoiced = matches(lines);
  const areas = [...new Set([...invoiced, ...matches(notes)])];
  const subject = areas[0] ?? "home maintenance";
  const title = subject.charAt(0).toUpperCase() + subject.slice(1) + " in " + suburb;
  return {
    title,
    description: "A look at our work on " + subject + " at a home in " + suburb + ".",
    body: "## The job in " + suburb + "\n\n" +
      (areas.length ? "This job involved " + areas.join(", ") + "." : "") +
      "\n\n## What we did\n\n" + (invoiced.length ? invoiced.map(x => "- " + x).join("\n") : ""),
  };
}
