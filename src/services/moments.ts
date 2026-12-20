import { buildWatchUrl } from "../security/urlValidator";

export interface Moment { seconds:number; label:string }

// Only interpret OpenTube's own timestamp bullets. Never navigate to a URL from a note.
export function parseMoments(note:string,id:string):Moment[] {
  const url=buildWatchUrl(id);
  const header=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(note);
  const ids=header?.[1].match(/^video_id:.*$/gm);
  if (!header || ids?.length!==1 || /^video_id:[ \t]*["']?([\w-]+)["']?[ \t]*$/.exec(ids[0])?.[1]!==id)
    throw Error("The note doesn't match this video.");
  const rows:Moment[]=[];
  let fence="";
  for (const line of note.slice(header[0].length).split(/\r?\n/)) {
    const marker=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim()===marker) fence="";
      continue;
    }
    if (marker) { fence=marker; continue; }
    const link=/^- \[(\d{1,5}:[0-5]\d(?::[0-5]\d)?)\]\(([^)]+)\)(?:\s+(.*))?$/.exec(line);
    if (!link) continue;
    const seconds=link[1].split(":").reduce((total,n)=>total*60+Number(n),0);
    if (seconds>31536000 || link[2]!==url+"&t="+seconds+"s") continue;
    rows.push({seconds,label:(link[3]??"").trim().slice(0,160)});
  }
  return rows.sort((a,b)=>a.seconds-b.seconds);
}
