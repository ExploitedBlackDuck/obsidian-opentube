import { it } from "node:test";
import assert from "node:assert/strict";
import { Modal, type WorkspaceLeaf } from "obsidian";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";
import OpenTubePlugin from "../src/main";

for (const scenario of ["Settings active", "same window", "popout note", "closed source"]) {
  it("routes the player before creating the iframe: " + scenario, () => {
    const events:string[] = [];
    const settings = {name:"settings"};
    const source = {
      name: scenario === "popout note" ? "popout" : "note",
      defaultView: { closed: scenario === "closed source", focus() {} },
      body: {appendChild(el:typeof container) {
        assert.equal(el,container);
        events.push("move");
        el.ownerDocument = source;
      }},
    };
    const container: {ownerDocument:{name:string}} = {ownerDocument:source};
    const content = {
      createDiv(){return this;},
      empty(){events.push("empty");},
      createEl(tag:string, opts:{attr?:{src:string}}) {
        if (tag === "iframe") {
          events.push("frame "+container.ownerDocument.name);
          assert.match(opts.attr!.src,/&start=83$/);
        }
        return {ownerDocument:{defaultView:null},addEventListener(){}};
      },
    };
    const previous = Object.getOwnPropertyDescriptor(globalThis,"activeDocument");
    Object.defineProperty(globalThis,"activeDocument",{configurable:true,value:scenario==="same window"?source:settings});
    const original = Object.getOwnPropertyDescriptors(Modal.prototype);
    Object.assign(Modal.prototype,{
      containerEl:container,contentEl:content,modalEl:{addClass(){}},titleEl:{setText(){}},
      shouldRestoreSelection:true,
      open(this:Modal){
        assert.equal(this.shouldRestoreSelection,scenario==="same window");
        events.push("open");
        container.ownerDocument = scenario === "same window" ? source : settings;
      },
      close(this:Modal){this.onClose?.();}
    });
    try {
      const plugin = {refreshService:{getRuntimeState:()=>({})},store:{activity:{record(){}},getSettings:()=>({}),getVideo:()=>undefined},
        noteService:{savedBody:async()=>""}} as unknown as OpenTubePlugin;
      const view=new OpenTubeDashboardView({} as WorkspaceLeaf,plugin);
      const play=()=>view.playEmbedded({id:"OTdemo12345",title:"Lesson"},83,source as unknown as Document);
      if (scenario==="closed source") {
        assert.throws(play);
        assert.deepEqual(events,[]);
        return;
      }
      play();
      assert.deepEqual(events,["open",...(scenario==="same window"?[]:["move"]),"frame "+source.name]);
      plugin.activePlayer!.close();
      assert.equal(plugin.activePlayer,undefined);
      assert.equal(events[events.length-1],"empty");
    } finally {
      if(previous) Object.defineProperty(globalThis,"activeDocument",previous);
      else Reflect.deleteProperty(globalThis,"activeDocument");
      for(const key of Object.keys(Modal.prototype)) Reflect.deleteProperty(Modal.prototype,key);
      Object.defineProperties(Modal.prototype,original);
    }
  });
}

it("routes Reading view playback to the note even when a dashboard in another window is reused", async () => {
  const source = {} as Document;
  const video = {id:"OTdemo12345",title:"Lesson"};
  const calls:unknown[][] = [];
  const view = Object.assign(Object.create(OpenTubeDashboardView.prototype), {
    containerEl:{ownerDocument:{}},
    playEmbedded(...args:unknown[]) { calls.push(args); }
  });
  const workspace = {getLeavesOfType:()=>[{view}]};
  const plugin = {app:{workspace}} as unknown as OpenTubePlugin;
  await OpenTubePlugin.prototype["playFromNote"].call(plugin,video,83,source);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],video);
  assert.equal(calls[0][1],83);
  assert.equal(calls[0][2],source);
});
