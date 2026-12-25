import { Settings } from "../../util/Settings.js";
export interface SceneFacts { key:string; place:string; kind:string; canned:string; exits:string[]; present:string[]; items:string[]; time?:string; full?:boolean; }
export type NarratorState="off"|"not-started"|"preparing"|"ready"|"failed";
export interface NarratorStatus { state:NarratorState; progress:number; message:string; }
const cache=new Map<string,string>(); let engine:any=null, loading:Promise<any>|null=null;
let state:NarratorState="not-started", progress=0, message="not downloaded yet";
const listeners=new Set<(s:NarratorStatus)=>void>();
export const MODEL_ID="Llama-3.2-3B-Instruct-q4f16_1-MLC";
export function narratorStatus():NarratorStatus{return {state:Settings.aiNarrator?state:"off",progress,message};}
export function onNarratorStatus(fn:(s:NarratorStatus)=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
function setStatus(s:NarratorState,p=progress,m=message){state=s;progress=p;message=m;const snap=narratorStatus();for(const fn of listeners)fn(snap);}
export function buildPrompt(f:SceneFacts){return {system:"You are the narrator of a cozy text RPG, like a D&D DM. Second person, present tense, 2-4 vivid sentences. Describe ONLY the listed scene facts. Never invent exits, items, people, doors, or dangers. Never decide the player's actions or feelings. No lists, no meta talk.",user:`Place: ${f.place}\nKind: ${f.kind}\nTime: ${f.time??"unknown"}\nExits (only these): ${f.exits.join(", ")||"none stated"}\nPresent (only these): ${f.present.join(", ")||"no one"}\nVisible items (only these): ${f.items.join(", ")||"none"}\nAuthored description to re-voice faithfully:\n${f.canned}`}}
const DIRS=["north","south","east","west","northeast","northwest","southeast","southwest","upstairs","downstairs"];
export function validate(text:string,f:SceneFacts):boolean{const t=text.trim(); if(t.length<20||t.length>900)return false; const low=t.toLowerCase(); if(/secret door|hidden door|trapdoor/.test(low)&&!/secret|hidden|trapdoor/.test(f.canned.toLowerCase()))return false; for(const d of DIRS){if(new RegExp(`\\b${d}\\b`).test(low)&&!f.exits.join(" ").toLowerCase().includes(d)&&!f.canned.toLowerCase().includes(d))return false;} if(/\byou (feel|decide|choose|realize)\b/.test(low))return false; return true;}
async function loadWebllm(){const href=globalThis.location?.href??"http://localhost/rpg/";const base=href.endsWith("/")?href:href.replace(/[^/]*$/,"");const count=Number(await (await fetch(new URL("webllm-parts.txt?v=__BUILD__",base))).text());if(!Number.isInteger(count)||count<1)throw new Error("webllm missing");const parts:string[]=[];for(let i=0;i<count;i++){const res=await fetch(new URL(`webllm-part-${i}.txt?v=__BUILD__`,base));if(!res.ok)throw new Error("webllm missing");parts.push(await res.text());}const url=URL.createObjectURL(new Blob(parts,{type:"text/javascript"}));return await import(/* @vite-ignore */ url);}
export function prepareNarrator():Promise<boolean>{
 if(!Settings.aiNarrator)return Promise.resolve(false);
 if(engine){setStatus("ready",1,"ready");return Promise.resolve(true);}
 loading??=(async()=>{
  setStatus("preparing",0,"downloading / loading model");
  const mod:any=await loadWebllm();
  const eng=await mod.CreateMLCEngine(MODEL_ID,{initProgressCallback:(r:any)=>setStatus("preparing",typeof r?.progress==="number"?r.progress:progress,String(r?.text??"downloading / loading model"))});
  engine=eng;setStatus("ready",1,"ready");return eng;
 })();
 return loading.then(()=>true).catch((e:any)=>{console.error("[narrator] load failed",e);loading=null;setStatus("failed",progress,"could not load ("+String(e?.message??e).slice(0,160)+"); authored text will be used");return false;});
}
export async function narrate(f:SceneFacts):Promise<string>{
 if(!Settings.aiNarrator)return f.canned;
 const hit=cache.get(f.key); if(hit)return hit;
 if(!engine){void prepareNarrator();return f.canned;}
 try{
  const p=buildPrompt(f);
  const reply:any=await Promise.race([engine.chat.completions.create({messages:[{role:"system",content:p.system},{role:"user",content:p.user}],temperature:0.8,top_p:0.9,max_tokens:220}),new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),30000))]);
  const text=String(reply?.choices?.[0]?.message?.content??"").trim();
  if(!validate(text,f))return f.canned;
  cache.set(f.key,text);return text;
 }catch{return f.canned;}
}
export const narratorCacheSize=()=>cache.size;
