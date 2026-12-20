import { TranscriptError } from "./transcriptError";
import type { VaultFileAdapter } from "./noteService";
import type { VideoItem } from "../types/models";
import { clock } from "./videoFormat";
import { jump, quote, markdown, parseTranscript, pathFor, saveTranscript, searchTranscripts } from "./transcripts";

export { pathFor as transcriptPath } from "./transcripts";

export function citation(raw:string, format:"pandoc"|"bare") {
  const key = raw.trim().replace(/^@/,"");
  if (!/^[\p{L}\p{N}_][\p{L}\p{N}_.:+-]{0,119}$/u.test(key)) throw new TranscriptError("trCitation");
  return format === "bare" ? "@"+key : "[@"+key+"]";
}

export function renderTranscript(video:Pick<VideoItem,"id"|"title">, raw:string) {
  return markdown({id:video.id,title:video.title,cues:parseTranscript(raw)});
}

export class Research {
  constructor(private vault: VaultFileAdapter) {}
  async save(video: VideoItem, raw: string) {
    await saveTranscript(this.vault,{id:video.id,title:video.title,cues:parseTranscript(raw)});
    return pathFor(video.id);
  }
  async search(query:string, cancelled:()=>boolean) {
    if (!query.trim()) return [];
    const page = await searchTranscripts(this.vault,query,0,()=>!cancelled());
    return page.results.map(({id,title,cue,snippet}) => ({
      id,title,path:pathFor(id),text:snippet,url:jump(id,cue.start),
      stamp:cue.start === null ? undefined : clock(cue.start),
      entry:quote({id,title,cues:[{start:cue.start,text:snippet}]},{first:0,last:0}),
    }));
  }
}
