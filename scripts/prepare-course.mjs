// Optional, manual metadata export. This file never runs inside Obsidian.
import {execFileSync} from "node:child_process";
import {writeFileSync} from "node:fs";

function prepare(input) {
  const url = new URL(input);
  const id = url.searchParams.get("list");
  if (url.protocol !== "https:" || !["www.youtube.com","youtube.com","m.youtube.com"].includes(url.host) ||
      url.username || url.password || !["/playlist","/watch"].includes(url.pathname) ||
      url.searchParams.getAll("list").length !== 1 || !/^PL(?:[A-Za-z0-9_-]{32}|[A-Fa-f0-9]{16})$/.test(id))
    throw Error("Use a public YouTube playlist link.");
  const text = execFileSync("yt-dlp",["--ignore-config","--no-plugin-dirs","--no-cache-dir",
    "--flat-playlist","--skip-download","--abort-on-error","--playlist-end","5001","--dump-single-json",
    "--","https://www.youtube.com/playlist?list="+id],
    {shell:false, timeout:90000, maxBuffer:24*1024*1024, encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  const p = JSON.parse(text);
  if (p.id !== id || !Array.isArray(p.entries) || !p.entries.length || p.entries.length>5000 ||
      !Number.isInteger(p.playlist_count) || p.playlist_count !== p.entries.length)
    throw Error("The playlist count couldn't be verified. No file was written.");
  const entries = p.entries.map((e,index)=>{
    if (!e || typeof e.id !== "string" || !/^[\w-]{11}$/.test(e.id)) throw Error("Incomplete playlist entry.");
    if (e.playlist_index != null && e.playlist_index !== index + 1)
      throw Error("Unexpected lesson position. No file was written.");
    return {id:e.id,title:e.title,availability:e.availability,channel_id:e.channel_id};
  });
  const path = id+".json";
  writeFileSync(path,JSON.stringify({_type:"playlist",id,title:p.title,playlist_count:entries.length,entries}),
    {flag:"wx",mode:0o600});
  console.log("Saved "+entries.length+" lesson references in "+path);
}
try { prepare(process.argv[2]); }
catch (error) {
  console.error(error.code==="EEXIST" ? "That file already exists. Move it before exporting again." :
    error.code==="ENOENT" ? "Install yt-dlp before preparing a course." :
    error.code || error.status !== undefined ? "Couldn't export this public playlist. Check the link and yt-dlp installation." : error.message);
  process.exitCode=1;
}
