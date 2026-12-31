import {it} from "node:test";
import {expect} from "expect";
import {OpenTubeSettingTab} from "../src/ui/settingsTab";
import {type App,Setting} from "obsidian";
import type OpenTubePlugin from "../src/main";
import {MemoryStorageAdapter,OpenTubeStore} from "../src/storage/store";

it("indexes the settings without rendering or making requests and saves the request cap",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  let syncs=0;
  const plugin={store,refreshService:{syncRateLimiterFromSettings(){syncs++;}}};
  const tab=new OpenTubeSettingTab({} as App,plugin as unknown as OpenTubePlugin);
  const definitions=tab.getSettingDefinitions();
  const rows=definitions.flatMap(row=>"items" in row ? row.items : [row]);
  expect(definitions).toHaveLength(9);
  expect(definitions[1].name).toContain("Load remote thumbnails");
  const page=definitions.find(row=>"items" in row);
  if (!page || !("items" in page)) throw Error("Missing settings page");
  expect(page.name).toBe("Advanced settings");
  expect(page.items.map(row=>row.name)).toContain("Max concurrent feed requests");
  expect(definitions.map(row=>row.name)).not.toContain("Enable OpenMarks saving");
  const names=rows.map(r=>r.name);
  expect(names).toContain("Video notes folder");
  expect(names).toContain("Use video title as filename");
  expect(names).toContain("Default playback");
  expect(names).toContain("Privacy and network requests");
  expect(names).toContain("Load remote thumbnails (i.ytimg.com)");
  expect(names).toContain("Enable OpenMarks saving");
  expect(new Set(names).size).toBe(rows.length);
  Object.assign(tab,{containerEl:{addClass(){}}});
  const values:string[]=[];
  let change!:(value:string)=>Promise<void>;
  const dropdown={
    addOption(value:string){values.push(value);return this;},
    setValue(){return this;},
    onChange(fn:typeof change){change=fn;return this;}
  };
  const setting={addDropdown(fn:(d:typeof dropdown)=>void){fn(dropdown);}};
  rows.find(r=>r.name==="Max concurrent feed requests")!.render(setting as unknown as Setting);
  expect(values).toEqual(["1","2","3","4","5","6"]);
  await change("4");
  expect(store.getSettings().maxConcurrentRequests).toBe(4);
  expect(syncs).toBe(1);
});

it("reads the latest shortcut and playback choice when Obsidian reuses indexed rows",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const tab=new OpenTubeSettingTab({} as App,{store} as unknown as OpenTubePlugin);
  Object.assign(tab,{containerEl:{addClass(){}}});
  const definitions=tab.getSettingDefinitions();
  const rows=definitions.flatMap(row=>"items" in row ? row.items : [row]);
  let selected="";
  let change!:(key:string)=>Promise<void>;
  const dropdown={
    addOption(){return this;},
    setValue(value:string){selected=value;return this;},
    onChange(fn:typeof change){change=fn;return this;}
  };
  const setting={addDropdown(fn:(d:typeof dropdown)=>void){fn(dropdown);}};
  for (const [name,next] of [["Capture time shortcut","Y"],["Default playback","embedded"],["Capture time shortcut","off"]]) {
    const row=rows.find(item=>item.name===name)!;
    row.render(setting as unknown as Setting);
    await change(next);
    row.render(setting as unknown as Setting);
    expect(selected).toBe(next);
  }
});

it("renders a collapsed Advanced section on hosts using the legacy display method", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const tab = new OpenTubeSettingTab({} as App, {store} as unknown as OpenTubePlugin);
  const structure: string[] = [];
  const details = {
    createEl(tag:string, options:{text:string}) {
      structure.push(tag + " " + options.text);
    },
  };
  Object.assign(tab, {containerEl:{
    empty() {},
    createEl(tag:string, options: {attr?:Record<string,string>}) {
      expect(tag).toBe("details");
      expect(options.attr?.open).toBeUndefined();
      return details;
    },
  }});
  const proto = Setting.prototype;
  const previous = Object.getOwnPropertyDescriptors(proto);
  const names: string[] = [];
  const chain = () => proto;
  Object.assign(proto, {
    setName(name:string) { names.push(name); return proto; },
    setDesc:chain, setClass:chain, setHeading:chain, addText:chain,
    addButton:chain, addDropdown:chain, addToggle:chain,
  });
  Object.assign(tab.containerEl, {addClass() {}});
  try {
    tab.display();
    expect(structure[0]).toBe("summary Advanced settings");
    expect(names.indexOf("Video notes folder")).toBeLessThan(names.indexOf("OpenMarks integration"));
    expect(names).toContain("Max concurrent feed requests");
    expect(names).toContain("Default playback");
  } finally {
    for (const key of Object.keys(proto)) {
      if (!Object.prototype.hasOwnProperty.call(previous,key)) Reflect.deleteProperty(proto,key);
    }
    Object.defineProperties(proto,previous);
  }
});
