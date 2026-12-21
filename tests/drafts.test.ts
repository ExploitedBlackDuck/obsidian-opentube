import { it } from "node:test";
import { expect } from "expect";
import { VideoDrafts } from "../src/services/drafts";

const id="12345678901";
function editor(session:VideoDrafts,video=id) {
  const time={value:""} as HTMLInputElement;
  const text={value:""} as HTMLTextAreaElement;
  return {time,text,...session.bind(video,time,text)};
}
it("restores the correct timestamp and text across player and details without crossing vaults",()=>{
  const session=new VideoDrafts();
  const player=editor(session);
  player.time.value="1:23";
  player.text.value="Key point";
  player.update();
  player.detach();
  expect(editor(session,"22222222222").text.value).toBe("");
  expect(editor(new VideoDrafts()).text.value).toBe("");
  const details=editor(session);
  expect(details.time.value).toBe("1:23");
  expect(details.text.value).toBe("Key point");
  details.text.value+=" [@smith2026]";
  details.update();
  expect(player.text.value).toBe("Key point");
  expect(editor(session).text.value).toContain("[@smith2026]");
  session.clear();
  expect(details.text.value).toBe("");
  expect(session.get(id).time).toBe("");
});
it("keeps invalid and failed drafts but clears a saved draft everywhere",async()=>{
  const session=new VideoDrafts();
  const a=editor(session), b=editor(session);
  session.set(id,"1:60","retry");
  await expect(session.save(id,async()=>{})).rejects.toThrow("timestamp");
  expect(a.time.value).toBe("1:60");
  session.set(id,"1:23","retry");
  await expect(session.save(id,async()=>{throw Error("offline");})).rejects.toThrow("offline");
  expect(b.text.value).toBe("retry");
  await session.save(id,async entry=>{expect(entry).toContain("&t=83s) retry");});
  expect(a.text.value+b.text.value+a.time.value+b.time.value).toBe("");
});
it("blocks double submission and preserves edits made during a slow save",async()=>{
  const session=new VideoDrafts();
  session.set(id,"0:00","first");
  let finish!:()=>void;
  const saving=session.save(id,()=>new Promise<void>(done=>{finish=done;}));
  await expect(session.save(id,async()=>{})).rejects.toThrow("already");
  session.set(id,"0:04","second");
  finish();
  await saving;
  expect(session.get(id)).toEqual({time:"0:04",text:"second"});
});

import { DraftRecovery } from "../src/storage/draftRecovery";
function device(){
  let data:unknown=null;
  const messages:string[]=[];
  let blocked=false;
  const store={loadLocalStorage:()=>data,saveLocalStorage:(_key:string,value:unknown)=>{
    if(blocked) throw Error("Quota");
    data=structuredClone(value);
  }};
  function start(){
    const drafts=new VideoDrafts();
    drafts.connect(new DraftRecovery(store,message=>messages.push(message)));
    return drafts;
  }
  return {start,messages,block:(value:boolean)=>{blocked=value;},read:()=>data};
}
it("opts in per vault, restores on restart and erases local copies on opt out",()=>{
  const local=device(), a=local.start();
  a.set(id,"0:16","private");
  expect(local.read()).toBeNull();
  expect(a.setRecovery(true)).toBe(true);
  a.clear();
  const b=local.start();
  expect(b.get(id)).toEqual({time:"0:16",text:"private"});
  expect(device().start().get(id).text).toBe("");
  b.setRecovery(false);
  expect(b.get(id).text).toBe("private");
  expect(local.read()).toBeNull();
  expect(local.start().enabled).toBe(false);
});
it("requires review after an interrupted save and preserves edits on slow writes",async()=>{
  const local=device(), a=local.start();
  a.setRecovery(true);
  a.set(id,"0:16","first");
  await a.save(id,async()=>{
    const restart=local.start();
    expect(restart.needsReview(id)).toBe(true);
    await expect(restart.save(id,async()=>{})).rejects.toThrow("Check");
    a.set(id,"0:22","second");
  });
  const b=local.start();
  expect(b.get(id).text).toBe("second");
  expect(b.needsReview(id)).toBe(false);
  await expect(b.save(id,async()=>{throw Error("offline");})).rejects.toThrow("offline");
  expect(local.start().get(id).text).toBe("second");
  await b.save(id,async()=>{});
  expect(local.start().get(id).text).toBe("");
});
it("warns on storage failure or conflict and never overwrites newer work",()=>{
  const local=device(), a=local.start();
  a.setRecovery(true);
  const b=local.start();
  local.block(true);
  a.set(id,"","local edits");
  expect(a.get(id).text).toBe("local edits");
  expect(local.messages.length).toBe(1);
  local.block(false);
  b.set(id,"","newer");
  a.set(id,"","stale");
  expect(local.start().get(id).text).toBe("newer");
  b.set(id,"","");
  expect(local.start().get(id).text).toBe("");
});
it("keeps a pending marker when cleanup fails and allows explicit review after restart",async()=>{
  const local=device(), a=local.start();
  a.setRecovery(true);
  a.set(id,"0:16","check this");
  await a.save(id,async()=>{local.block(true);});
  local.block(false);
  const b=local.start();
  expect(b.needsReview(id)).toBe(true);
  b.set(id,"0:17","edited");
  expect(b.needsReview(id)).toBe(true);
  b.review(id);
  expect(local.start().needsReview(id)).toBe(false);
  await b.save(id,async()=>{});
  expect(local.start().get(id).text).toBe("");
});
