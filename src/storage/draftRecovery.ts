// Obsidian 1.8.7+ provides device-local storage scoped to the current vault.
interface LocalStore {
  loadLocalStorage?(key:string):unknown;
  saveLocalStorage?(key:string,value:unknown):void;
}
export interface StoredDraft { id:string; time:string; text:string; pending:boolean }

const warning="OpenTube couldn't update local drafts. Keep this vault open and save your work to Markdown before restarting.";

export class DraftRecovery<Host extends object = object> {
  enabled=false;
  private previous="null";
  private warned=false;
  constructor(private store:Host & LocalStore,private notify:(message:string)=>void, pluginId="opentube") {
    this.key=pluginId+":drafts:v1";
  }
  private readonly key:string;
  get available() {
    return typeof this.store.loadLocalStorage==="function" && typeof this.store.saveLocalStorage==="function";
  }
  load():StoredDraft[] {
    if (!this.available) return [];
    try {
      const raw=this.store.loadLocalStorage?.(this.key);
      if (raw==null) return [];
      if (!Array.isArray(raw)) throw Error();
      const seen=new Set<string>();
      const rows:StoredDraft[]=[];
      for (const item of raw as unknown[]) {
        if (!item || typeof item!=="object") throw Error();
        const {id,time,text,pending}=item as Partial<StoredDraft>;
        if (typeof id!=="string" || !/^[\w-]{11}$/.test(id) || seen.has(id) ||
          typeof time!=="string" || typeof text!=="string" || typeof pending!=="boolean") throw Error();
        seen.add(id);
        rows.push({id,time,text,pending});
      }
      this.previous=JSON.stringify(raw);
      this.enabled=true;
      return rows;
    } catch {
      this.notify("OpenTube couldn't read local drafts. Existing storage was left intact. Save new work before restarting.");
      return [];
    }
  }
  write(rows:StoredDraft[]|null):boolean {
    try {
      if (!this.available || JSON.stringify(this.store.loadLocalStorage?.(this.key) ?? null)!==this.previous)
        throw Error();
      const next=JSON.stringify(rows);
      this.store.saveLocalStorage?.(this.key,rows);
      if (JSON.stringify(this.store.loadLocalStorage?.(this.key) ?? null)!==next) throw Error();
      this.previous=next;
      this.enabled=rows!==null;
      this.warned=false;
      return true;
    } catch {
      if (!this.warned) this.notify(warning);
      this.warned=true;
      return false;
    }
  }
}
