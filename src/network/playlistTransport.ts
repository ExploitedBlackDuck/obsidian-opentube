import {requestUrl, type RequestUrlParam} from "obsidian";
import {isPlaylist} from "../security/urlValidator";
import type {Activity} from "./activity";

type Send = (params:RequestUrlParam)=>Promise<{status:number;text:string}>;
let inFlight=0;

// Obsidian's native requestUrl has no abort hook. Keep outstanding calls bounded
// even when the student closes a preview before its response arrives.
export function playlistTransport(signal:AbortSignal, activity:Activity, send:Send=requestUrl) {
  return async (url:string,body?:string):Promise<string>=>{
    if(signal.aborted) throw Error("Import cancelled.");
    const id = new URL(url).searchParams.get("list");
    const get = body === undefined;
    if (get ? !id || !isPlaylist(id) || url !== "https://www.youtube.com/playlist?list="+id
            : url !== "https://www.youtube.com/youtubei/v1/browse" || !body || body.length>65536) {
      throw Error("Unexpected playlist request.");
    }
    if(inFlight>=2) throw Error("A playlist request is still finishing. Try again shortly.");
    inFlight++;
    try {
      activity.record("playlist");
      const result=await send({url,method:get?"GET":"POST",throw:false,
        headers:{"Accept-Language":"en-US,en;q=0.9"},
        ...(get?{}:{contentType:"application/json",body})});
      if(signal.aborted) throw Error("Import cancelled.");
      if(result.status!==200 || !result.text || result.text.length>16000000)
        throw Error("Couldn't retrieve a complete public playlist. Try again or use a local export.");
      return result.text;
    } finally { inFlight--; }
  };
}
