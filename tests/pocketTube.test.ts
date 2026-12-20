import {it} from "node:test";
import {expect} from "expect";
import {OpenTubeStore, MemoryStorageAdapter} from "../src/storage/store";
import {previewPocketTube,importPocketTube,pocketLimit} from "../src/storage/pocketTube";

const first="UC"+"a".repeat(22),second="UC"+"b".repeat(22);
const sample=JSON.stringify({
  ysc_settings:{sub_groups:{Study:{German:true}},token:"private"},
  ysc_meta:[second],ysc_collection:[first],ysc_statistics:[first],
  Study:[first,"invalid",null],German:[second,first],Empty:[]
});
async function library(){
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  return store;
}

it("previews locally, keeps the first membership and merges nested groups once",async()=>{
  const store=await library();
  const start=JSON.stringify(store.getData());
  const plan=previewPocketTube(store,sample);
  expect(JSON.stringify(store.getData())).toBe(start);
  expect(plan).toMatchObject({newCollections:3,newChannels:2,repeated:1,skipped:2});
  expect(JSON.stringify(plan)).not.toContain("private");
  await importPocketTube(store,plan);
  expect(store.getCollectionPath(store.getChannel(first)!.collectionId!)).toBe("Study");
  const child=store.getChannel(second)!.collectionId!;
  expect(store.listCollections().find(c=>c.id===child)?.parentId).toBe(store.getChannel(first)!.collectionId);
  const again=previewPocketTube(store,sample);
  expect(again).toMatchObject({existing:2,newChannels:0,newCollections:0});
  expect(await importPocketTube(store,again)).toEqual({channelsAdded:0,collectionsAdded:0});
});
it("keeps local titles and placement even if a channel is added after preview",async()=>{
  const store=await library();
  await store.addChannel({id:first,title:"Local"});
  const plan=previewPocketTube(store,sample);
  expect(plan.existing).toBe(1);
  await store.addChannel({id:second,title:"Later"});
  await importPocketTube(store,plan);
  expect(store.getChannel(first)).toMatchObject({title:"Local",collectionId:null});
  expect(store.getChannel(second)).toMatchObject({title:"Later",collectionId:null});
});
it("rejects malformed or ambiguous hierarchies, oversized files and unrelated JSON",async()=>{
  const store=await library();
  for(const sub_groups of [{A:{B:1},B:{A:1}},{A:{X:1}},{A:{C:1},B:{C:1}}]){
    expect(()=>previewPocketTube(store,JSON.stringify({ysc_settings:{sub_groups},A:[first],B:[],C:[]}))).toThrow();
  }
  for(const raw of ["{","null","x".repeat(pocketLimit+1),JSON.stringify({Study:[first]}),
    JSON.stringify({ysc_settings:{},A:[first],a:[]}),JSON.stringify({ysc_settings:{},A:["https://example.org"]})]){
    expect(()=>previewPocketTube(store,raw)).toThrow();
  }
  expect(store.listCollections()).toHaveLength(0);
});
it("uses generated collection IDs and ignores untrusted metadata",async()=>{
  const store=await library();
  const raw=JSON.stringify({ysc_settings:{},["__proto__"]:[first],ysc_popup:[second]});
  await importPocketTube(store,previewPocketTube(store,raw));
  expect(store.getChannel(first)?.collectionId).not.toBe("__proto__");
  expect(store.getChannel(second)).toBeFalsy();
});
