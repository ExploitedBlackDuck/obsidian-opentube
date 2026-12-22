// Optional offline smoke test using linkedom in a separate test-only dependency folder.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { resolveObjectURL } from "node:buffer";

export async function transcriptSmoke(api, app, commands, notices, dependencies, view, tab) {
  const {parseHTML} = createRequire(path.resolve(dependencies,"package.json"))("linkedom");
  const {document,window} = parseHTML("<html><body></body></html>");
  Object.assign(window.HTMLElement.prototype,{
    createEl(tag, options={}) {
      const e = document.createElement(tag);
      if(options.cls)e.className=options.cls;
      if(options.text)e.textContent=options.text;
      if(options.value!==undefined)e.setAttribute("value",options.value);
      if(options.type)e.setAttribute("type",options.type);
      for(const [k,v] of Object.entries(options.attr ?? {}))e.setAttribute(k,v);
      this.append(e);return e;
    },
    createSpan(opts) {return this.createEl("span",opts);},
    createDiv(opts) {return this.createEl("div",opts);},
    setText(value){this.textContent=value;},
    setAttr(key,value){this.setAttribute(key,value);},
    empty(){this.replaceChildren();},
    toggleClass(cls,on){this.classList.toggle(cls,on);},
    addClass(cls){this.classList.add(cls);},
    removeClass(cls){this.classList.remove(cls);},
    appendText(value){this.append(document.createTextNode(value));},
    setSelectionRange(from,to){this.selectionStart=from;this.selectionEnd=to;},
  });
  let modal,picker;
  Object.assign(api.Modal.prototype,{
    open(){modal=this;this.contentEl=document.createElement("div");return this.onOpen();},
    close(){this.onClose();},setTitle(t){this.title=t;}
  });
  Object.assign(api.FuzzySuggestModal.prototype,{open(){picker=this;},setPlaceholder(){}});
  const notes=new Map([["Reading.md","Original paragraph."]]);
  const get = p => notes.has(p) ? Object.assign(new api.TFile(p),{extension:"md"}) : null;
  Object.assign(app.vault,{
    getMarkdownFiles:()=>[...notes.keys()].map(get),getAbstractFileByPath:p=>{
      const children=[...notes.keys()].filter(name=>name.startsWith(p+"/")).map(get);
      return children.length ? Object.assign(new api.TFolder(),{children}) : get(p);
    },
    read:async f=>notes.get(f.path),
    create:async(p,text)=>{assert.ok(!notes.has(p));notes.set(p,text);},
    process:async(f,change)=>notes.set(f.path,change(notes.get(f.path)))
  });
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  async function command(id){commands.find(c=>c.id===id).callback();await turn();}
  function find(selector){const el=modal.contentEl.querySelector(selector);assert.ok(el,selector);return el;}
  async function click(label){
    const target=Array.from(modal.contentEl.querySelectorAll("button")).find(b=>b.textContent===label);
    assert.ok(target,label+" missing. "+notices.at(-1));
    target.click();await turn();
  }
  for(const [id,title] of [["dSysVid0001","One"],["22222222222","Two"]]){
    await command("import-transcript");
    find("input").value="https://youtu.be/"+id+"?tracking=ignore";
    find("input[placeholder^='Video title']").value=title;
    find("textarea").value="1:23 Public\n1:25 records in the news";
    await click("Save Markdown");
    assert.ok(notes.has("OpenTube/Transcripts/"+id+".md"),String(notices.at(-1)));
    modal.close();
  }
  await command("search-transcripts");
  find("input").value="public records";
  find("form").onsubmit({preventDefault(){}});
  await turn();
  assert.equal(modal.contentEl.querySelectorAll(".ot-tr-item").length,2);
  const href=find("a").getAttribute("href");
  assert.equal(href,"https://www.youtube.com/watch?v=22222222222&t=83s");
  await click("Extract passage");
  find("textarea").setSelectionRange(7,14);
  await click("Choose note…");
  picker.app=app;
  assert.deepEqual(picker.getItems().map(n=>n.path),["Reading.md"]);
  picker.onChooseItem(get("Reading.md"));await turn();
  assert.equal(notes.get("Reading.md"),"Original paragraph.\n\n> records\n>\n> [Two · 1:25](https://www.youtube.com/watch?v=22222222222&t=85s)\n");
  await click("Save to video note");
  assert.ok(notes.get("OpenTube/Excerpts/22222222222.md").includes("&t=85s"));
  await click("Back to results");
  assert.equal(find("input").value,"public records");
  modal.close();
  // Run the player with a detached YouTube frame and local fixture captions.
  const body=document.createElement("div");
  document.body.append(body);
  Object.assign(api.Modal.prototype,{contentEl:body,modalEl:body,titleEl:{setText(){}},
    open(){modal=this;if(this.onOpen){this.contentEl=document.createElement("div");return this.onOpen();}}});
  view.app=app;
  view.playEmbedded({id:"22222222222",title:"Two"});
  const player=modal;
  const panel=find(".ot-player-transcript");
  const draft=find(".ot-video-notes");
  draft.value="unsaved thought";
  draft.oninput();
  panel.open=true;
  panel.ontoggle();
  await turn();
  const field=find(".ot-player-transcript input");
  const search=async text=>{
    field.value=text;
    panel.querySelector("form").onsubmit({preventDefault(){}});
    await turn();
  };
  await search("PUBLIC records");
  assert.equal(panel.querySelectorAll(".ot-tr-item").length,1);
  assert.ok(panel.textContent.includes("Jump to 1:23"));
  await click("Quote");
  find("textarea").setSelectionRange(7,14);
  await click("Choose note…");
  picker.onChooseItem(get("Reading.md"));await turn();
  assert.equal(notes.get("Reading.md").split("&t=85s").length,2);
  assert.match(String(notices.at(-1)),/already/);
  await click("Save to video note");
  const saved=[...notes.keys()].find(k=>k.endsWith("/YouTube - 22222222222.md"));
  assert.ok(saved,String(notices.at(-1)));
  assert.ok(notes.get(saved).includes("&t=85s"));
  await click("Save to video note");
  assert.match(String(notices.at(-1)),/already/);
  assert.equal(notes.get(saved).split("&t=85s").length,2);
  await click("Back to player");
  modal=player;
  assert.equal(field.value,"PUBLIC records");
  assert.equal(draft.value,"unsaved thought");
  const file="OpenTube/Transcripts/22222222222.md";
  notes.set(file,notes.get(file)+"- Untimed words\n- Untimed words\n");
  await search("untimed");
  assert.equal(panel.querySelectorAll(".ot-tr-item").length,2);
  assert.ok(!panel.textContent.includes("Jump to"));
  await search("absent");
  assert.match(panel.textContent,/No matches/);
  notes.delete(file);
  await search("");
  assert.match(panel.textContent,/Import transcript/);
  assert.equal(draft.value,"unsaved thought");
  player.close();
  const linkedNote=notes.get(saved);
  const before=new Map(notes);
  const source="https://www.youtube.com/watch?v=22222222222";
  const header="# Two\n\n[Source video]("+source+")\n\n";
  const lines=Array.from({length:20000},(_,n)=>"- ["+Math.floor(n/60)+":"+String(n%60).padStart(2,"0")+"]("+source+"&t="+n+"s) Straße für ältere Autos "+n+"\n");
  notes.set(file,header+lines.join(""));
  const read=app.vault.read;
  let reads=0;
  app.vault.read=async f=>{reads++;return read(f);};
  function checkControls(de) {
    view.filterBarEl=document.createElement("div");
    view.renderFilterBar();
    const options=[...view.filterBarEl.querySelectorAll("select option")];
    const label=value=>options.find(o=>o.value===value)?.textContent;
    assert.equal(label("watched"),de?"Gesehen":"Watched");
    assert.equal(label("watch_later"),de?"Später ansehen":"Watch Later");
    assert.equal(label("year"),de?"Letzte 365 Tage":"Last Year");
    assert.equal(label("newest"),de?"Neueste zuerst":"Newest First");
    tab.containerEl=document.createElement("div");
    const choices=new Map();
    const dropdown={
      addOption(key,text){choices.set(key,text);return this;},
      setValue(value){this.selected=value;return this;},
      onChange(){return this;}
    };
    const name=de?"Standardwiedergabe":"Default playback";
    const definitions=tab.getSettingDefinitions();
    const advanced=definitions.find(row=>row.type==="page");
    assert.equal(advanced.name,de?"Erweiterte Einstellungen":"Advanced settings");
    assert.ok(advanced.items.some(row=>row.name.includes("OpenMarks")));
    assert.ok(!definitions.some(row=>row.name.includes("OpenMarks")));
    definitions.find(row=>row.name===name).render({addDropdown(fn){fn(dropdown);}});
    assert.equal(choices.get("ask"),de?"Jedes Mal fragen":"Ask every time");
    assert.equal(choices.get("browser"),de?"Standardbrowser":"Default browser");
    assert.ok(choices.has(dropdown.selected));
    return [options.map(o=>o.value),[...choices.keys()],dropdown.selected];
  }
  api.testLocale="de-AT";
  const germanValues=checkControls(true);
  // Open the compiled details dialog from a real card. Record the Setting controls.
  const rows=[], actions=new Map();
  Object.assign(api.Setting.prototype,{
    setName(name){this.name=name;rows.push(this);return this;},
    setDesc(){return this;},
    addDropdown(fn){
      this.options=new Map();
      fn(this);
      return this;
    },
    addOption(key,text){this.options.set(key,text);return this;},
    setValue(value){this.value=value;return this;},
    onChange(fn){this.change=fn;return this;},
    addToggle(fn){fn(this);return this;},
    addText(fn){this.inputEl=document.createElement("input");fn(this);return this;},
    setPlaceholder(){return this;},
    addButton(fn){fn(this);return this;},
    setButtonText(label){this.label=label;return this;},setCta(){return this;},
    setDisabled(){return this;},setClass(){return this;},
    onClick(fn){actions.set(this.label,fn);return this;}
  });
  api.testLocale="en";
  await command("import-export-library");
  // Exercise the shipped dialog and actual JSON Blob without a system download.
  const originalClick=window.HTMLAnchorElement.prototype.click;
  let exported;
  try {
    window.HTMLAnchorElement.prototype.click=function(){
      assert.match(this.download,/^opentube-backup-.*\.json$/);
      exported=resolveObjectURL(this.href);
    };
    actions.get("Download JSON")();
  } finally {
    window.HTMLAnchorElement.prototype.click=originalClick;
  }
  assert.equal(exported.type,"application/json");
  const backupText=await exported.text();
  const backup=JSON.parse(backupText);
  assert.equal(backup.format,"opentube-backup");
  const ImportDialog=modal.constructor;
  const Store=modal.store.constructor;
  let disk=null;
  async function restore(mode) {
    const target=new Store({load:async()=>structuredClone(disk),save:async data=>{disk=structuredClone(data);}});
    await target.load();
    const dialog=new ImportDialog(app,target);
    dialog.close=()=>{dialog.closed=true;};
    dialog.open();
    const toggle=rows.findLast(r=>r.name==="Overwrite existing viewing status on JSON import");
    assert.equal(toggle.value,false);
    find(".opentube-import-textarea").value=backupText;
    const submit=actions.get("Preview import");
    const snapshot=structuredClone(disk);
    await submit();
    const status=find(".opentube-modal-status");
    assert.match(status.textContent,mode==="fresh"?/4 new channels · 11 new videos · 0 status conflicts\./:/0 new channels · 0 new videos · 1 status conflict\./);
    if(mode==="overwrite"){
      toggle.change(true);
      assert.equal(status.textContent,"");
      await submit();
      assert.match(status.textContent,/Backup statuses will replace/);
    }
    assert.deepEqual(disk,snapshot);
    assert.ok(!dialog.closed);
    await submit();
    assert.equal(dialog.closed,true,status.textContent);
    assert.equal(Object.keys(disk.videos).length,11);
    assert.equal(Object.keys(disk.channels).length,4);
    assert.equal(Object.keys(disk.collections).length,4);
    return target;
  }
  const restored=await restore("fresh");
  const id="dSysVid0001";
  const later=backup.data.videos[id].watchLater;
  await restored.toggleWatchLater(id,!later);
  await restore("keep");
  assert.equal(disk.videos[id].watchLater,!later);
  await restore("overwrite");
  assert.equal(disk.videos[id].watchLater,later);
  console.log("PASS compiled JSON download Blob, empty restore, preview reset and both conflict choices");
  await command("import-export-library");
  api.testLocale="de-DE";
  const isolated=new Store({load:async()=>structuredClone(disk),save:async()=>{}});
  await isolated.load();
  const germanDialog=new ImportDialog(app,isolated);
  germanDialog.close=()=>{germanDialog.closed=true;};
  germanDialog.open();
  assert.match(germanDialog.contentEl.textContent,/Google Takeout/);
  const germanArea=find(".opentube-import-textarea");
  const germanStatus=find(".opentube-modal-status");
  const germanPreview=actions.get("Importvorschau");
  germanArea.value=backupText;
  rows.findLast(r=>r.name==="Wiedergabestatus beim JSON-Import überschreiben").change(true);
  await germanPreview();
  assert.match(germanStatus.textContent,/0 Statuskonflikte/);
  await isolated.toggleWatchLater(id,!later);
  await germanPreview();
  assert.match(germanStatus.textContent,/Prüfe die Vorschau erneut/);
  assert.ok(!germanDialog.closed);
  assert.equal(isolated.getVideo(id).watchLater,!later);
  await germanPreview();
  assert.match(germanStatus.textContent,/1 Statuskonflikt\./);
  const csvPicker = find(".opentube-file-input");
  const csvText = "\uFEFFChannel Id,Channel Url,Channel Title\r\n" + Array.from({length:1465},(_,i)=>{
    const key = "UC"+String(i).padStart(22,"0");
    return key+",http://www.youtube.com/channel/"+key+',"Lab, '+i+'"';
  }).join("\r\n");
  const oldReader = globalThis.FileReader;
  let reader;
  try {
    globalThis.FileReader = class {
      readAsText(file) { reader=this; this.result=new TextDecoder().decode(file.bytes); }
    };
    csvPicker.files=[{name:"subscriptions.csv",size:Buffer.byteLength(csvText),bytes:Buffer.from(csvText)}];
    csvPicker.dispatchEvent(new window.Event("change"));
    await germanPreview();
    assert.equal(germanStatus.textContent,"");
    reader.onload();
    reader.onloadend();
    await germanPreview();
    assert.match(germanStatus.textContent,/1465 neu · 0 Duplikate · 0 ungültig/);
    assert.equal(isolated.listChannels().length,4);
    console.log("PASS simulated file selection and 1465-row CSV preview without writes");
  } finally {
    if (oldReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader=oldReader;
  }
  const csvId = "UC"+"x".repeat(22);
  germanArea.value="Channel Id,Channel Url,Channel Title\n"+csvId+",http://example.org,Privat";
  germanArea.dispatchEvent(new window.Event("input"));
  await germanPreview();
  assert.match(germanStatus.textContent,/abweichende URL \(1\)/);
  assert.ok(!germanStatus.textContent.includes("Privat"));
  germanArea.value="Channel Id,Channel Url,Channel Title\n"+csvId+",http://www.youtube.com/channel/"+csvId+",Beispiel";
  germanArea.dispatchEvent(new window.Event("input"));
  await germanPreview();
  assert.match(germanStatus.textContent,/1 neu · 0 Duplikate · 0 ungültig. Vorschau: Beispiel/);
  assert.equal(isolated.listChannels().length,4);
  await germanPreview();
  assert.equal(isolated.listChannels().length,5);
  console.log("PASS German CSV preview, confirmation and stale backup protection");
  await command("import-export-library");
  const pt=find(".ot-pocket-import");
  const filePicker=pt.querySelector("input");
  const apply=pt.querySelector("button");
  const fixtureId="UC"+"q".repeat(22);
  const fixture=JSON.stringify({ysc_settings:{sub_groups:{Lab:{Test:true}}},Lab:[],Test:[fixtureId]});
  const choose=async text=>{
    Object.defineProperty(filePicker,"files",{value:[{text,size:100}],configurable:true});
    filePicker.dispatchEvent(new window.Event("change"));
    await turn();
  };
  let finishOld;
  await choose(()=>new Promise(resolve=>{finishOld=resolve;}));
  await choose(async()=>"{}");
  finishOld(fixture);await turn();
  assert.ok(apply.disabled);
  assert.match(pt.textContent,/nicht unterstützt/);
  await choose(async()=>fixture);
  assert.match(pt.textContent,/Lab \/ Test \(1\)/);
  assert.ok(!apply.disabled);
  assert.ok(!modal.store.getChannel(fixtureId));
  const write=app.vault.adapter.write;
  app.vault.adapter.write=async()=>{throw Error("Simulated storage failure");};
  apply.click();await turn();
  assert.match(pt.textContent,/Import fehlgeschlagen/);
  assert.ok(!modal.store.getChannel(fixtureId));
  app.vault.adapter.write=write;
  await choose(async()=>fixture);
  apply.click();
  assert.ok(apply.disabled);
  await turn();
  assert.equal(modal.store.getChannel(fixtureId)?.title,fixtureId);
  console.log("PASS PocketTube local file preview, stale file rejection and confirmed import");
  window.DocumentFragment.prototype.createEl=window.HTMLElement.prototype.createEl;
  view.contentElArea=document.createElement("div");
  // Simulate image events locally. No connections to YouTube are needed.
  {
    const sample={id:"44444444444",title:"Test",channelTitle:"Test channel",
      publishedAt:"2026-01-01",watchStatus:"new",watchLater:false,inLatestFeed:true};
    const expected="https://i.ytimg.com/vi/44444444444/hqdefault.jpg";
    const alternate="https://i1.ytimg.com/vi/44444444444/hqdefault.jpg";
    const prefs=view.plugin.store.getSettings();
    const savedPref=prefs.loadRemoteThumbnails;
    const draw=(thumbnailUrl)=>{
      const item=view.buildVideoItemElement({...sample,thumbnailUrl});
      document.body.append(item);
      return item;
    };
    const error=img=>img.dispatchEvent(new window.Event("error"));
    prefs.loadRemoteThumbnails=false;
    view.footerEl=document.createElement("div");
    const previousVideos=view.visibleVideos;
    const store=view.plugin.store;
    const update=store.updateSettings;
    const changes=[];
    try {
      store.updateSettings=async patch=>{changes.push(patch);Object.assign(prefs,patch);return prefs;};
      const switchEl=()=>view.footerEl.querySelector('[role="switch"]');
      view.visibleVideos=[];
      view.renderFooter();
      assert.equal(switchEl(),null);
      view.visibleVideos=[sample];
      for(const enabled of [false,true]){
        view.renderFooter();
        assert.equal(switchEl().getAttribute("aria-checked"),String(enabled));
        switchEl().click();
        await turn();
      }
      assert.deepEqual(changes,[{loadRemoteThumbnails:true},{loadRemoteThumbnails:false}]);
    } finally {
      store.updateSettings=update;
      view.visibleVideos=previousVideos;
    }
    const local=draw(alternate);
    assert.equal(local.querySelector("img"),null);
    local.remove();
    prefs.loadRemoteThumbnails=true;
    for(const url of [undefined,"https://invalid.example/track",expected]){
      const item=draw(url);
      const image=item.querySelector("img");
      assert.equal(image.src,expected);
      assert.equal(image.getAttribute("referrerpolicy"),"no-referrer");
      error(image);
      assert.equal(item.querySelector("img"),null);
      assert.ok(item.querySelector(".opentube-thumb-placeholder"));
      item.remove();
    }
    const item=draw(alternate);
    const image=item.querySelector("img");
    assert.equal(image.src,alternate);
    error(image);
    assert.equal(image.src,expected);
    error(image);
    assert.equal(item.querySelector("img"),null);
    item.remove();
    const stale=draw(alternate);
    prefs.loadRemoteThumbnails=false;
    error(stale.querySelector("img"));
    assert.equal(stale.querySelector("img"),null);
    stale.remove();
    prefs.loadRemoteThumbnails=savedPref;
    console.log("PASS local placeholders, trusted fallback, one retry and thumbnail opt-out");
  }
  const card=view.buildVideoItemElement({id:"33333333333",title:"Beispiel",channelTitle:"Kanal A",
    publishedAt:"2026-01-01",watchStatus:"watching",watchLater:true,inLatestFeed:false});
  assert.equal(card.querySelectorAll(".opentube-video-actions button").length,4);
  assert.match(card.textContent,/Notiz/);
  const more=card.querySelector('[aria-label="Weitere Videoaktionen"]');
  more.getBoundingClientRect=()=>({left:10,bottom:30});
  more.click();
  assert.equal(api.menuItems.get("Angefangen").checked,true);
  assert.ok(api.menuItems.has("Als gesehen markieren"));
  api.menuItems.get("Videodetails").run();
  assert.ok(!find(".ot-metadata").hasAttribute("open"));
  assert.ok(find(".ot-metadata").contains(find(".opentube-modal-meta")));
  assert.ok(!find(".ot-metadata").contains(find(".ot-video-notes")));
  assert.match(find(".opentube-modal-meta").textContent,/Status: Angefangen • Später ansehen • Lokal archiviert/);
  assert.equal(rows.find(row=>row.name==="Format und Dauer").inputEl.getAttribute("aria-label"),"Videodauer");
  const viewing=rows.find(row=>row.name==="Wiedergabestatus");
  assert.equal(viewing.value,"watching");
  assert.equal(viewing.options.get("watching"),"Angefangen");
  modal.close();
  // Exercise URL edits with the compiled resolver and offline channel IDs.
  const sourceId="UC"+"a".repeat(22), otherId="UC"+"b".repeat(22), freshId="UC"+"c".repeat(22);
  const sourceChannel={id:sourceId,url:"https://www.youtube.com/channel/"+sourceId,title:"Quelle",excludeShorts:false};
  const channels=new Map([[sourceId,{...sourceChannel}],[otherId,{id:otherId,excludeShorts:true}]]);
  const mutations=[];
  const store={
    getSettings:()=>({requestTimeoutMs:1000}),
    getChannel:id=>channels.get(id),
    addChannel:async channel=>channels.set(channel.id,channel),
    updateChannel:async (id,patch)=>{mutations.push(id);Object.assign(channels.get(id),patch);},
    removeChannel:async (id,deleteVideos)=>{assert.equal(deleteVideos,false);channels.delete(id);}
  };
  let selected,refreshed;
  async function edit(url,response){
    rows.length=0;
    actions.clear();
    view.editChannel(sourceChannel);
    modal.store=store;
    modal.select=id=>{selected=id;};
    modal.close=()=>{};
    modal.refreshService={
      getRuntimeState:()=>({activeChannelIds:new Set()}),
      refreshChannel:async id=>{
        refreshed=id;
        if(response==="throw")throw Error("offline");
        return {ok:response==="ok",newVideosCount:0,channelTitle:"Ziel"};
      }
    };
    rows.find(row=>row.name==="Kanal-URL oder @Handle").change(url);
    await actions.get("Speichern und aktualisieren")();
  }
  await edit(otherId,"ok");
  assert.equal(selected,otherId);
  assert.deepEqual(mutations,[]);
  assert.equal(channels.get(otherId).excludeShorts,true);
  selected=undefined;
  for(const response of ["failed","throw"]){
    await edit(sourceChannel.url+"/videos",response);
    assert.equal(refreshed,sourceId);
    assert.deepEqual(channels.get(sourceId),sourceChannel);
    await edit(freshId,response);
    assert.equal(refreshed,freshId);
    assert.equal(channels.has(freshId),false);
    assert.equal(selected,undefined);
  }
  assert.deepEqual(mutations,[sourceId,sourceId,sourceId,sourceId]);
  await actions.get("Ältere Videos")();
  assert.ok(modal.contentEl.textContent.includes("ohne Google-API-Schlüssel"));
  assert.ok(modal.contentEl.textContent.includes("OpenTube speichert den Schlüssel nicht"));
  assert.equal(find("textarea").value,"video_id,title,published,format,duration\n");
  assert.equal(find('input[type="password"]').getAttribute("autocomplete"),"off");
  assert.deepEqual([...rows.find(row=>row.name==="Neueste Uploads").options.keys()],["30","50"]);
  modal.close();
  rows.length=0;
  view.editChannel({...sourceChannel,id:"PL"+"a".repeat(32)});
  assert.equal(find("h2").textContent,"Playlist-Einstellungen: Quelle");
  assert.ok(rows.some(row=>row.name==="Playlist-URL"));
  assert.ok(!rows.some(row=>row.name==="Shorts beim Aktualisieren ausschließen"));
  console.log("PASS German subscription settings, isolated URL changes and failed refresh rollback");
  view.playEmbedded({id:"22222222222",title:"Two"});
  const germanPlayer=modal;
  const german=find(".ot-player-transcript");
  assert.equal(german.querySelector("summary").textContent,"Transkript durchsuchen");
  assert.equal(find(".ot-video-notes").getAttribute("aria-label"),"Videonotiz");
  assert.equal(find(".ot-video-notes").value,"unsaved thought");
  assert.equal(reads,0);
  german.open=true;
  german.ontoggle();
  await turn();
  const germanSearch=async text=>{
    german.querySelector("input").value=text;
    german.querySelector("form").onsubmit({preventDefault(){}});
    await turn();
  };
  const start=performance.now();
  await germanSearch("FÜR ÄLTERE");
  const elapsed=Math.round(performance.now()-start);
  assert.match(german.textContent,/1–50 von 20000 Textstellen/);
  assert.equal(german.querySelectorAll(".ot-tr-item").length,50);
  assert.equal(reads,2);
  await click("Weiter");
  assert.match(german.textContent,/51–100 von 20000 Textstellen/);
  assert.equal(reads,2);
  await click("Zurück");
  assert.equal(reads,2);
  await germanSearch("Autos 19999");
  assert.match(german.textContent,/1–1 von 1 Textstelle(?!n)/u);
  assert.ok(german.textContent.includes("Springe zu 5:33:19"));
  await click("Zitieren");
  assert.ok(find("textarea").value.includes("Autos 19999"));
  notes.set("Zitate.md","Meine Notizen");
  await click("Notiz auswählen…");
  picker.onChooseItem(get("Zitate.md"));await turn();
  assert.equal(notes.get("Zitate.md"),"Meine Notizen\n\n> Straße für ältere Autos 19999\n>\n> [Two · 5:33:19]("+source+"&t=19999s)\n");
  const beforeDuplicate=notes.get("Zitate.md");
  await click("Notiz auswählen…");
  picker.onChooseItem(get("Zitate.md"));await turn();
  assert.equal(String(notices.at(-1)),"Diese Textstelle steht bereits in der Notiz.");
  assert.equal(notes.get("Zitate.md"),beforeDuplicate);
  notes.delete("Zitate.md");
  await click("Zurück zum Player");
  modal=germanPlayer;
  assert.equal(find(".ot-video-notes").value,"unsaved thought");
  germanPlayer.close();
  await command("import-transcript");
  find("input").value="https://youtu.be/22222222222";
  find("textarea").value="00:00:10,000 --> 00:00:03,000\nFalsche Reihenfolge";
  await click("Als Markdown speichern");
  assert.equal(String(notices.at(-1)),"Der Zeitraum des Untertitels ist ungültig.");
  assert.ok(find("textarea").value.includes("Falsche Reihenfolge"));
  modal.close();
  api.testLocale="en";
  assert.deepEqual(checkControls(false),germanValues);
  app.vault.read=read;
  assert.equal(notes.get(saved),linkedNote);
  assert.equal(notes.get(file),header+lines.join(""));
  notes.delete(file);
  assert.deepEqual(notes,before);
  console.log("PASS German player, 20000 timed captions, pagination without reread, final quote and unchanged files ("+elapsed+" ms search)");
  console.log("PASS in-player transcript isolation, quote, duplicate prevention, draft, untimed and missing captions");
  console.log("PASS compiled transcript import, cross-video phrase, jump, selection, note picker, excerpt and back");
}
