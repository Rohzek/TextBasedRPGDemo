import { Settings } from "../../util/Settings.js";
export interface SceneFacts { key:string; place:string; kind:string; canned:string; exits:string[]; present:string[]; items:string[]; time?:string; calendar?:string; weather?:string; season?:string; full?:boolean; absent?:string[]; }
export type NarratorState="off"|"not-started"|"preparing"|"ready"|"failed";
export interface NarratorStatus { state:NarratorState; progress:number; message:string; }
const cache=new Map<string,string>(); let engine:any=null, loading:Promise<any>|null=null;
let state:NarratorState="not-started", progress=0, message="not downloaded yet";
const listeners=new Set<(s:NarratorStatus)=>void>();
export type NarratorWriting="writing"|"used"|"fallback";
const writingListeners=new Set<(s:NarratorWriting,place:string)=>void>();
export function onNarratorWriting(fn:(s:NarratorWriting,place:string)=>void){writingListeners.add(fn);return()=>{writingListeners.delete(fn);};}
function emitWriting(s:NarratorWriting,place:string){for(const fn of writingListeners){try{fn(s,place);}catch{}}}
export const MODEL_ID="Llama-3.2-3B-Instruct-q4f16_1-MLC";
// Canonical NPC personhood/pronouns (Erika, 2026-12-25 fencing batch):
// the narrator called Lamp furniture and misgendered Wickhin, so
// present-NPC facts state personhood, role, and pronouns explicitly,
// and validation rejects narration that misgenders a present NPC.
export const NPC_PRONOUNS:Record<string,string>={Rose:"she/her",Ali:"she/her",Mousey:"she/her",Erika:"she/her",Holo:"she/her",Elior:"he/him",Lamp:"he/him",Ben:"he/him",Liefling:"he/him",Lawrence:"he/him",Skye:"they/them",Wickhin:"they/them"};
export const NPC_ROLES:Record<string,string>={Rose:"the Merchant",Ali:"the Spell Merchant",Mousey:"the Cleric",Erika:"the Innkeeper",Holo:"the Market Trader",Elior:"the Banker",Lamp:"the Drunk",Ben:"the Blacksmith",Liefling:"the Mayor",Lawrence:"the Market Trader",Skye:"the Recovery Broker",Wickhin:"the Retrainer"};
/** Explicit present-fact for a named NPC: "Lamp the Drunk (a person, he/him)". */
export function npcFact(name:string):string{const role=NPC_ROLES[name];const pro=NPC_PRONOUNS[name];return role&&pro?`${name} ${role} (a person, ${pro})`:name;}
// Named town animals and where they belong. Major is anchored in
// the alley, Lugnut at the forge; Winnie/Simba wander but are only
// present where the engine lists them. Mentioning a named animal
// that is neither present nor in the authored text is relocation.
export const NAMED_ANIMALS:Record<string,string>={Major:"the alley cat, anchored in the alley",Lugnut:"the grey workshop cat, at Ben's forge",Winnie:"a round grey cat who wanders town",Simba:"an orange cat who wanders town",Kovu:"an orange cat who wanders town",Stella:"a black dog who wanders town",Biscuit:"a dog who wanders town",Captain:"a dog who wanders town"};
function expandPresent(present:string[]):string[]{return present.map(s=>{for(const name of Object.keys(NPC_PRONOUNS)){if(new RegExp(`\\b${name}\\b`).test(s)&&!/a person/.test(s))return npcFact(name);}return s;});}

export function narratorStatus():NarratorStatus{return {state:Settings.aiNarrator?state:"off",progress,message};}
export function onNarratorStatus(fn:(s:NarratorStatus)=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
function setStatus(s:NarratorState,p=progress,m=message){state=s;progress=p;message=m;const snap=narratorStatus();for(const fn of listeners)fn(snap);}
export function buildPrompt(f:SceneFacts){return {system:"You are the narrator of a cozy text RPG, like a D&D DM. Second person, present tense, 2-4 vivid sentences. Describe ONLY the listed scene facts. Never invent exits, items, doors, or dangers. Background dressing is welcome (a dawn sweeper, pigeons, laundry, distant sounds), but never invent a pettable animal, a monster, or a named character who is not listed as present, and never move a named animal from where it belongs. Every listed person is a person: use exactly the pronouns given for them, never others, and never describe a person as an object or animal. Never decide the player's actions or feelings. No lists, no meta talk. The player is AT the named place: never relocate them to a different place (a square, street, or other building); nearby places may only be mentioned as nearby, never as where the player stands.",user:`Place (the player is standing here): ${f.place}\nKind: ${f.kind}\nTime: ${f.time??"unknown"}\nCalendar: ${f.calendar??"unknown"}\nSeason: ${f.season??"unknown"}\nWeather (only this weather; never describe different weather): ${f.weather??"unknown"}\nExits (only these): ${f.exits.join(", ")||"none stated"}\nPresent (only these people/animals; pronouns are canonical, use exactly these): ${expandPresent(f.present).join("; ")||"no one"}\nNot here (do not describe as present): ${(f.absent??[]).join("; ")||"no named regulars elsewhere stated"}\nVisible items (only these): ${f.items.join(", ")||"none"}\nAuthored description to re-voice faithfully:\n${f.canned}`}}
const DIRS=["north","south","east","west","northeast","northwest","southeast","southwest","upstairs","downstairs"];
const GENDER_WORDS:Record<string,string[]>={"she/her":["she","her","hers","herself","woman","lady","girl"],"he/him":["he","him","his","himself","man","guy","boy"],"they/them":["they","them","their","theirs","themselves"]};
function hasWord(s:string,w:string){return new RegExp(`\\b${w}\\b`).test(s);}
function presentNpcs(f:SceneFacts):string[]{const joined=f.present.join("; ");return Object.keys(NPC_PRONOUNS).filter(n=>new RegExp(`\\b${n}\\b`).test(joined));}
function misgenderReason(text:string,f:SceneFacts):string|null{
 const sentences=text.split(/(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean);
 for(const name of presentNpcs(f)){
  const mine=NPC_PRONOUNS[name];
  const wrong=Object.entries(GENDER_WORDS).filter(([g])=>g!==mine&&!(mine!=="they/them"&&g==="they/them")).flatMap(([,ws])=>ws);
  // Lamp is a person, not furniture; Mousey is a person, not a rodent.
  if(name==="Lamp"&&/\b(a|the) lamp\b[^.]*\b(removed|rest|gesturing|sleeps|sleeping|mumbling|appears to be|illuminating the area)\b/i.test(text))return "described Lamp the Drunk (a person, he/him) as a lamp/furniture";
  if(name==="Mousey"&&/\b(tiny|small|little)?\s*(mouse|rodent)\b/i.test(text)&&!/mousey/i.test(text.replace(/\b(mouse|rodent)\b/i,"")))return "described Mousey the Cleric (a person, she/her) as a rodent";
  for(let i=0;i<sentences.length;i++){
   const s=sentences[i], low=s.toLowerCase();
   const mentions=new RegExp(`\\b${name}\\b`).test(s);
   const otherNpcs=presentNpcs(f).filter(n=>n!==name&&new RegExp(`\\b${n}\\b`).test(s));
   if(mentions&&otherNpcs.length===0){
    // Gendered noun in apposition: "Wickhin, a bespectacled woman"
    const appos=new RegExp(`\\b${name}\\b\\s*(,|is)\\s+(a|an|the)\\s+(\\w+\\s+){0,2}(woman|lady|girl|man|guy|boy)\\b`).exec(s);
    if(appos&&wrong.includes(appos[4].toLowerCase()))return `misgendered ${name} (${mine}) as "${appos[4]}"`;
    const bad=wrong.filter(w=>hasWord(low,w));
    const good=GENDER_WORDS[mine].some(w=>hasWord(low,w));
    // Reject when wrong-gender words appear in the NPC's own
    // sentence and no correct pronoun anchors it. A dressing
    // person in the same sentence ("a woman sweeps...") is
    // allowed: she is not the NPC.
    const dressing=/\b(a|the|someone|somebody)\s+(\w+\s+){0,2}(woman|man|lady|sweeper|stranger|figure)\b/.test(low)&&!appos;
    if(bad.length&&!good&&!dressing)return `misgendered ${name} (${mine}) with "${bad[0]}"`;
    if(bad.length&&good&&bad.some(w=>["woman","lady","girl","man","guy","boy"].includes(w))&&appos)return `misgendered ${name} (${mine}) as "${appos[4]}"`;
   }
   // Pronoun opening the next sentence after the NPC's sentence:
   // "Wickhin looks up. Her eyes crinkle."
   if(mentions&&i+1<sentences.length){
    const next=sentences[i+1].toLowerCase();
    const first=next.split(/\s+/).slice(0,3).join(" ");
    const bad=wrong.filter(w=>hasWord(first,w));
    const anyNpc=presentNpcs(f).some(n=>new RegExp(`\\b${n}\\b`).test(sentences[i+1]));
    if(bad.length&&!anyNpc)return `misgendered ${name} (${mine}) with "${bad[0]}"`;
   }
  }
 }
 return null;
}
function creatureReason(text:string,f:SceneFacts):string|null{
 const low=text.toLowerCase(), canned=f.canned.toLowerCase(), present=f.present.join("; ").toLowerCase();
 for(const name of Object.keys(NAMED_ANIMALS)){
  if(new RegExp(`\\b${name}\\b`).test(text)&&!present.includes(name.toLowerCase())&&!new RegExp(`\\b${name}\\b`).test(f.canned))
   return `relocated/invented named animal ${name} (${NAMED_ANIMALS[name]}), not present here`;
 }
 // Invented pettable animals / monsters. Dressing (pigeons, bees,
 // a dawn sweeper) stays allowed; creatures the authored text or
 // present list actually place here stay allowed. A hollow/sign/
 // statue shaped like a creature is scenery, not a creature.
 for(const c of ["dog","cat","kobold","goblin","wolf","bear","boar","monster","prowler"]){
  if(!hasWord(low,c))continue;
  if(present.includes(c))continue;
  const inCanned=hasWord(canned,c);
  const sceneryOnly=inCanned&&new RegExp(`(${c}[- ]shaped|shaped like a[^.]*${c}|${c} hollow|hollow[^.]*${c}|sign[^.]*${c}|statue[^.]*${c}|carved[^.]*${c})`).test(canned)
    &&!new RegExp(`\\b${c}\\b[^.]*(is|asleep|sleeps|watches|sits|stands|darts|waits)`).test(canned.replace(new RegExp(`shaped like a[^.]*`,"g"),""));
  if(inCanned&&!sceneryOnly)continue;
  return `invented ${c} presence (no ${c} is present here)`;
 }
 return null;
}
export function validateReason(text:string,f:SceneFacts):string|null{const t=text.trim(); if(t.length<20)return "too short ("+t.length+" chars)"; if(t.length>900)return "too long ("+t.length+" chars)"; const low=t.toLowerCase(); const canned=f.canned.toLowerCase(); if(/secret door|hidden door|trapdoor/.test(low)&&!/secret|hidden|trapdoor/.test(canned))return "invented secret/hidden door"; if(/\btown square\b/.test(low)&&!/square/.test((f.place+" "+canned).toLowerCase()))return "relocated player to the town square"; for(const d of DIRS){if(new RegExp(`\\b${d}\\b`).test(low)&&!f.exits.join(" ").toLowerCase().includes(d)&&!canned.includes(d))return "invented exit/direction: "+d;} if(/\byou (feel|decide|choose|realize)\b/.test(low))return "decided player's feelings/actions"; const w=(f.weather??"").toLowerCase();
 if(w){const bad:Record<string,RegExp>={snow:/\b(snow|snowing|snowfall|blizzard)\b/,rain:/\b(rain|raining|downpour|drizzle)\b/,storm:/\b(thunder|lightning|storm)\b/,heat:/\b(heatwave|sweltering|scorching heat)\b/,frost:/\b(frost|frozen puddles|ice-skinned)\b/};
  for(const [kind,re] of Object.entries(bad)){if(kind!==w&&!(w==="storm"&&kind==="rain")&&re.test(low)&&!re.test(canned))return "contradicted weather: described "+kind+" but weather is "+w;}}
 const season=(f.season??"").toLowerCase();
 if(season){for(const other of ["spring","summer","autumn","winter"]){if(other!==season&&new RegExp("\\b"+other+"\\b").test(low)&&!new RegExp("\\b"+other+"\\b").test(canned))return "contradicted season: described "+other+" but season is "+season;}}
 return misgenderReason(t,f)??creatureReason(t,f);}
export function validate(text:string,f:SceneFacts):boolean{return validateReason(text,f)===null;}
async function loadWebllm(){const href=globalThis.location?.href??"http://localhost/rpg/";const base=href.endsWith("/")?href:href.replace(/[^/]*$/,"");const count=Number(await (await fetch(new URL("webllm-parts.txt?v=__BUILD__",base))).text());if(!Number.isInteger(count)||count<1)throw new Error("webllm missing");const parts:string[]=[];for(let i=0;i<count;i++){const res=await fetch(new URL(`webllm-part-${i}.txt?v=__BUILD__`,base));if(!res.ok)throw new Error("webllm missing");parts.push(await res.text());}const url=URL.createObjectURL(new Blob(parts,{type:"text/javascript"}));return await import(/* @vite-ignore */ url);}
export function nativeInvoke():((cmd:string,args?:any)=>Promise<any>)|null{const t=(globalThis as any).__TAURI__;return t?.core?.invoke??t?.invoke??null;}
let nativeReady=false;
export function prepareNarrator():Promise<boolean>{
 if(!Settings.aiNarrator)return Promise.resolve(false);
 const invoke=nativeInvoke();
 if(invoke){if(nativeReady){setStatus("ready",1,"ready (native)");return Promise.resolve(true);}
  loading??=(async()=>{setStatus("preparing",0,"starting native narrator (llama.cpp)");const ok=await invoke("narrator_prepare");if(!ok)throw new Error("native narrator unavailable (model or llama-server missing)");nativeReady=true;setStatus("ready",1,"ready (native)");return true;})();
  return loading.then(()=>true).catch((e:any)=>{console.error("[narrator] native load failed",e);loading=null;setStatus("failed",progress,"native narrator unavailable; authored text will be used");return false;});}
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
 const hit=cache.get(f.key); if(hit){emitWriting("used",f.place);return hit;}
 const invoke=nativeInvoke();
 if(invoke&&!nativeReady){console.log("[narrator] fell back on "+f.place+": native engine not ready ("+state+")");emitWriting("fallback",f.place);void prepareNarrator();return f.canned;}
 if(!invoke&&!engine){console.log("[narrator] fell back on "+f.place+": engine not ready ("+state+")");emitWriting("fallback",f.place);void prepareNarrator();return f.canned;}
 emitWriting("writing",f.place);
 try{
  const p=buildPrompt(f);
  const gen=invoke?invoke("narrator_generate",{system:p.system,user:p.user}).then((t:any)=>String(t??""))
   :engine.chat.completions.create({messages:[{role:"system",content:p.system},{role:"user",content:p.user}],temperature:0.8,top_p:0.9,max_tokens:220}).then((r:any)=>String(r?.choices?.[0]?.message?.content??""));
  const text=String(await Promise.race([gen,new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),30000))])).trim();
  const reason=validateReason(text,f);
  if(reason!==null){console.log("[narrator] fell back on "+f.place+": validation rejected ("+reason+")");emitWriting("fallback",f.place);return f.canned;}
  cache.set(f.key,text);emitWriting("used",f.place);return text;
 }catch(e:any){const msg=String(e?.message??e);console.log("[narrator] fell back on "+f.place+": "+(msg==="timeout"?"timeout after 30s":"engine error ("+msg.slice(0,160)+")"));emitWriting("fallback",f.place);return f.canned;}
}
export const narratorCacheSize=()=>cache.size;
