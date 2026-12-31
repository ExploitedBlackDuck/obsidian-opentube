import type { VaultFileAdapter } from "./noteService";
import type { VideoItem } from "../types/models";
import { clock } from "./videoFormat";
import {
  citationKey as citation,
  jump,
  quote,
  markdown,
  parseTranscript,
  pathFor,
  saveTranscript,
  searchTranscripts,
} from "./transcripts";

export { citation, pathFor as transcriptPath };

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
