// Use a fixed vocabulary. Raw invoice lines and private notes stay inside JMS.
const plumbing = [
  [/drip[- ]free/i,"Drip-Free House Call","Drip-Free House Calls"],
  [/toilet|cistern|tapware|\btap(s)?\b|mixer/i,"Leaking tap or toilet","tap and toilet repairs"],
  [/burst pipe|flexi hose|water main|concealed leak/i,"Leak investigation","water pipe leaks"],
  [/blocked drain|drain clearing|sewer|jetting/i,"Blocked drain","blocked drains"],
  [/hot water/i,"Hot water problem","hot water systems"],
  [/plumbing maintenance|general plumbing/i,"General plumbing","plumbing maintenance"]
] as const;
export function plumbingService(rows:string[]){
 return plumbing.find(([re])=>rows.some(s=>re.test(s)))?.[1];
}
const topics = [
  ...plumbing.map(([re,,label])=>[re,label] as const),
  [/repoint|re-point|ridge cap/i, "ridge capping and pointing"],
  [/roof tile|tiled roof|broken tile|cracked tile/i, "roof tiles"],
  [/gutter|downpipe/i, "gutters and downpipes"],
  [/flashings?\b/i, "roof flashing"],
  [/roof inspection|inspect.{0,12}roof/i, "roof inspection"],
  [/roof leak|leaking roof/i, "roof leak investigation"],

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
