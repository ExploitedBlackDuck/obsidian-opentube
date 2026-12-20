import type { DraftRecovery } from "../storage/draftRecovery";
import { timestampNote } from "./noteService";

type Draft = Readonly<{ time: string; text: string }>;
const empty: Draft = {time:"", text:""};

// Keep unfinished notes out of the library, vault files and exports.
export class VideoDrafts {
  private values = new Map<string,Draft>();
  private listeners = new Map<string,Set<(value:Draft)=>void>>();
  private saving = new Set<string>();

  private recovery?:DraftRecovery;
  private pending=new Map<string,Draft>();

  connect(storage:DraftRecovery) {
    this.recovery=storage;
    for (const {id,time,text,pending} of storage.load()) {
      const draft={time,text};
      this.values.set(id,draft);
      if (pending) this.pending.set(id,draft);
    }
  }
  get available() { return !!this.recovery?.available; }
  get enabled() { return !!this.recovery?.enabled; }
  private rows() {
    return Array.from(this.values,([id,draft])=>({id,...draft,pending:this.pending.get(id)===draft}));
  }
  setRecovery(enable:boolean) {
    return this.recovery?.write(enable ? this.rows() : null) ?? false;
  }
  private persist() {
    return !this.enabled || this.setRecovery(true);
  }
  needsReview(id:string) { return this.pending.has(id) && !this.saving.has(id); }
  review(id:string) {
    if (!this.needsReview(id)) return;
    this.pending.delete(id);
    this.persist();
  }

  get(id:string):Draft { return this.values.get(id) ?? empty; }

  set(id:string,time:string,text:string) {
    const old=this.get(id);
    if (old.time===time && old.text===text) return;
    const review=this.needsReview(id);
    if (time || text) this.values.set(id,{time,text});
    else this.values.delete(id);
    if (review) {
      if (time || text) this.pending.set(id,this.get(id));
      else this.pending.delete(id);
    }
    this.persist();
    this.listeners.get(id)?.forEach(notify=>notify(this.get(id)));
  }

  bind(id:string,time:HTMLInputElement,text:HTMLTextAreaElement) {
    const render=(value:Draft)=>{
      if (time.value!==value.time) time.value=value.time;
      if (text.value!==value.text) text.value=value.text;
    };
    const update=()=>this.set(id,time.value,text.value);
    const list=this.listeners.get(id) ?? new Set<(value:Draft)=>void>();
    this.listeners.set(id,list);
    list.add(render);
    render(this.get(id));
    time.oninput=text.oninput=update;
    return {update,detach:()=>{
      time.oninput=text.oninput=null;
      list.delete(render);
      if (!list.size) this.listeners.delete(id);
    }};
  }

  async save(id:string,append:(entry:string)=>Promise<void>) {
    if (this.saving.has(id)) throw Error("This video note is already being saved.");
    if (this.needsReview(id)) throw Error("Check the Markdown note first. This draft may already be saved.");
    this.saving.add(id);
    const snapshot=this.get(id);
    try {
      const entry=timestampNote(id,snapshot.time,snapshot.text);
      if (entry) {
        this.pending.set(id,snapshot);
        if (!this.persist()) throw Error("Local recovery failed. Turn off draft recovery before retrying.");
      }
      await append(entry);
      // Another window can edit the same draft during a vault write.
      if (snapshot===this.get(id)) this.set(id,"","");
    } finally {
      this.saving.delete(id);
      if (this.pending.delete(id) && this.get(id)===snapshot) this.persist();
    }
  }

  clear() {
    this.recovery=undefined;
    this.pending.clear();
    this.values.clear();
    this.listeners.forEach(list=>list.forEach(render=>render(empty)));
    this.listeners.clear();
  }
}
