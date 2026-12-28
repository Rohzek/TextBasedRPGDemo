import { Settings } from "../../util/Settings.js";
import { Storage } from "../../util/savegame/SaveStorage.js";
import { nativeInvoke } from "../../util/Standalone.js";
export { nativeInvoke };
export type LightMode="pitch-black"|"darkvision-dim"|"lit";
export interface SceneFacts { key:string; place:string; kind:string; canned:string; exits:string[]; present:string[]; items:string[]; time?:string; calendar?:string; weather?:string; season?:string; full?:boolean; absent?:string[];
/** Actual light here (0.7.1): stated to the model and fenced in
 * validation. Absent = lit/ordinary (town, woods, lit rooms). */
light?:LightMode;
/** Real interactable features present (e.g. "chest"), so validation
 * can fence invented ones. Items/canned mentions also count. */
features?:string[]; }
export type NarratorState="off"|"not-started"|"preparing"|"ready"|"failed";
export interface NarratorStatus { state:NarratorState; progress:number; message:string; }
const cache=new Map<string,string>(); let engine:any=null, loading:Promise<any>|null=null;
/** Cache persists in the save (0.7.1): same tile+conditions, same
 * words forever, across sessions. Keys already carry phase/date/
 * weather (town) and light mode (dungeon), so changed conditions
 * still get a fresh description. Capped FIFO so the save bundle
 * stays sane; toggling the narrator off keeps the cache. */
export const NARRATOR_CACHE_CAP=400;
let cacheLoaded=false;
export function loadNarratorCache():void{
 if(cacheLoaded)return; cacheLoaded=true;
 try{
  const text=Storage.current.readNarratorCache();
  if(!text)return;
  const parsed=JSON.parse(text);
  if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed)){
   for(const [k,v] of Object.entries(parsed)){
    if(typeof v==="string"&&v.length>0)cache.set(k,v);
   }
  }
 }catch(e){console.error("[narrator] cache load failed",e);}
}
function persistNarratorCache():void{
 try{
  while(cache.size>NARRATOR_CACHE_CAP){
   const oldest=cache.keys().next().value as string;
   cache.delete(oldest);
  }
  Storage.current.writeNarratorCache(JSON.stringify(Object.fromEntries(cache)));
 }catch(e){console.error("[narrator] cache save failed",e);}
}
function cacheSet(key:string,text:string):void{
 loadNarratorCache();
 cache.delete(key); cache.set(key,text);
 persistNarratorCache();
}
/** Test/debug view of the persisted cache. */
export function narratorCacheEntries():[string,string][]{
 loadNarratorCache(); return [...cache.entries()];
}
/** Initial status wording, truthful per platform: standalone
 * bundles the model (never "not downloaded"); only the web
 * build downloads it. Exported for tests. */
export function initialNarratorMessage(hasNative:boolean):string{
 return hasNative
  ? "bundled local model, not loaded yet"
  : "not downloaded yet";
}
let state:NarratorState="not-started", progress=0,
 message=initialNarratorMessage(nativeInvoke()!==null);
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
export function lightFact(f:SceneFacts):string{
 switch(f.light){
  case "pitch-black":return "pitch black -- no light at all, the player cannot see; describe only sound, smell, and touch, and never invent a light source";
  case "darkvision-dim":return "dark, seen only by darkvision -- shapes and outlines in shades of grey, no color, no fine detail, and no light source of any kind";
  default:return "lit";
 }
}
export function buildPrompt(f:SceneFacts){return {system:"You are the narrator of a cozy text RPG, like a D&D DM. Second person, present tense, 2-4 vivid sentences. Describe ONLY the listed scene facts. Never invent exits, items, doors, or dangers. Background dressing is welcome (a dawn sweeper, pigeons, laundry, distant sounds), but never invent a pettable animal, a monster, or a named character who is not listed as present, and never move a named animal from where it belongs. Every listed person is a person: use exactly the pronouns given for them, never others, and never describe a person as an object or animal. Never decide the player's actions or feelings. No lists, no meta talk. The player is AT the named place: never relocate them to a different place (a square, street, or other building); nearby places may only be mentioned as nearby, never as where the player stands. Obey the stated light exactly: in pitch black there is no sight at all (sound, smell, touch only; never invent a light source); in darkvision dim the player sees shapes and outlines only, in shades of grey, with no color and no fine detail and no light source; never invent an interactable-looking object (chest, altar, lever, fountain, and the like) that is not listed.",user:`Place (the player is standing here): ${f.place}\nKind: ${f.kind}\nTime: ${f.time??"unknown"}\nCalendar: ${f.calendar??"unknown"}\nSeason: ${f.season??"unknown"}\nWeather (only this weather; never describe different weather): ${f.weather??"unknown"}\nLight (actual, obey exactly): ${lightFact(f)}\nExits (only these): ${f.exits.join(", ")||"none stated"}\nPresent (only these people/animals; pronouns are canonical, use exactly these): ${expandPresent(f.present).join("; ")||"no one"}\nNot here (do not describe as present): ${(f.absent??[]).join("; ")||"no named regulars elsewhere stated"}\nVisible items (only these): ${f.items.join(", ")||"none"}\nAuthored description to re-voice faithfully:\n${f.canned}`}}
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
const LIGHT_SOURCES=/\b(braziers?|sconces?|torches|torch|lanterns?|candles?|glowing moss|glow|glowing|flames?|firelight|sunlight|moonlight|daylight|illuminated|bright|brightness|lit by|light (spills|fills|pools|streams|falls|catches))\b/i;
const COLOR_WORDS=["red","crimson","scarlet","blue","azure","green","emerald","golden","violet","purple","pink","orange","yellow","turquoise","amber"];
function lightReason(text:string,f:SceneFacts):string|null{
 const mode=f.light??"lit";
 if(mode==="lit")return null;
 const low=text.toLowerCase(), canned=f.canned.toLowerCase();
 const src=LIGHT_SOURCES.exec(text);
 if(src&&!LIGHT_SOURCES.test(f.canned))return `invented light source "${src[1]}" in a ${mode} room`;
 // A lowercase "lamp" is furniture; Lamp the Drunk is a person.
 if(/\blamp\b/.test(text)&&!/\blamp\b/.test(f.canned))return `invented light source "lamp" in a ${mode} room`;
 if(mode==="pitch-black"){
  if(/\byou (see|spot|notice|make out|glimpse)\b/i.test(text)&&!/\byou (see|spot|notice|make out|glimpse)\b/i.test(f.canned))
   return "described sight in pitch black";
  if(/\b(shadow|shadows|silhouette|outline|shape of)\b/i.test(text)&&!/\b(shadow|silhouette|outline)\b/i.test(f.canned))
   return "described visible shapes in pitch black";
 }
 // Darkvision is shades of grey: no color in dim (or pitch) text,
 // unless the authored text / visible items carry that color.
 const allowed=(canned+" "+f.items.join(" ")+" "+(f.features??[]).join(" ")).toLowerCase();
 for(const c of COLOR_WORDS){
  if(hasWord(low,c)&&!hasWord(allowed,c))return `described color "${c}" with no real light (${mode})`;
 }
 return null;
}
const INTERACTABLES=["chest","coffer","trunk","sarcophagus","pedestal","lever","altar","throne","cabinet","wardrobe","bookshelf","cauldron","fountain"];
function interactableReason(text:string,f:SceneFacts):string|null{
 const low=text.toLowerCase();
 const allowed=(f.canned+" "+f.place+" "+f.items.join(" ")+" "
  +(f.features??[]).join(" ")+" "+f.present.join(" ")).toLowerCase();
 for(const noun of INTERACTABLES){
  const mentioned=new RegExp(`\\b${noun}(e?s)?\\b`).test(low);
  if(!mentioned)continue;
  const real=new RegExp(`\\b${noun}(e?s)?\\b`).test(allowed);
  if(!real)return `invented interactable "${noun}" (none is here)`;
 }
 return null;
}
export function validateReason(text:string,f:SceneFacts):string|null{const t=text.trim(); if(t.length<20)return "too short ("+t.length+" chars)"; if(t.length>900)return "too long ("+t.length+" chars)"; const low=t.toLowerCase(); const canned=f.canned.toLowerCase(); if(/secret door|hidden door|trapdoor/.test(low)&&!/secret|hidden|trapdoor/.test(canned))return "invented secret/hidden door"; if(/\btown square\b/.test(low)&&!/square/.test((f.place+" "+canned).toLowerCase()))return "relocated player to the town square"; for(const d of DIRS){if(new RegExp(`\\b${d}\\b`).test(low)&&!f.exits.join(" ").toLowerCase().includes(d)&&!canned.includes(d))return "invented exit/direction: "+d;} if(/\byou (feel|decide|choose|realize)\b/.test(low))return "decided player's feelings/actions"; const w=(f.weather??"").toLowerCase();
 if(w){const bad:Record<string,RegExp>={snow:/\b(snow|snowing|snowfall|blizzard)\b/,rain:/\b(rain|raining|downpour|drizzle)\b/,storm:/\b(thunder|lightning|storm)\b/,heat:/\b(heatwave|sweltering|scorching heat)\b/,frost:/\b(frost|frozen puddles|ice-skinned)\b/};
  for(const [kind,re] of Object.entries(bad)){if(kind!==w&&!(w==="storm"&&kind==="rain")&&re.test(low)&&!re.test(canned))return "contradicted weather: described "+kind+" but weather is "+w;}}
 const season=(f.season??"").toLowerCase();
 if(season){for(const other of ["spring","summer","autumn","winter"]){if(other!==season&&new RegExp("\\b"+other+"\\b").test(low)&&!new RegExp("\\b"+other+"\\b").test(canned))return "contradicted season: described "+other+" but season is "+season;}}
 return misgenderReason(t,f)??creatureReason(t,f)??lightReason(t,f)??interactableReason(t,f);}
export function validate(text:string,f:SceneFacts):boolean{return validateReason(text,f)===null;}
async function loadWebllm(){const href=globalThis.location?.href??"http://localhost/rpg/";const base=href.endsWith("/")?href:href.replace(/[^/]*$/,"");const count=Number(await (await fetch(new URL("webllm-parts.txt?v=__BUILD__",base))).text());if(!Number.isInteger(count)||count<1)throw new Error("webllm missing");const parts:string[]=[];for(let i=0;i<count;i++){const res=await fetch(new URL(`webllm-part-${i}.txt?v=__BUILD__`,base));if(!res.ok)throw new Error("webllm missing");parts.push(await res.text());}const url=URL.createObjectURL(new Blob(parts,{type:"text/javascript"}));return await import(/* @vite-ignore */ url);}
let nativeReady=false;
export function prepareNarrator():Promise<boolean>{
 if(!Settings.aiNarrator)return Promise.resolve(false);
 const invoke=nativeInvoke();
 if(invoke){if(nativeReady){setStatus("ready",1,"ready (native)");return Promise.resolve(true);}
  loading??=(async()=>{setStatus("preparing",0,"loading local model (llama.cpp)");const ok=await invoke("narrator_prepare");if(!ok)throw new Error("native narrator unavailable (model or llama-server missing)");setStatus("preparing",0.9,"loading local model into memory");try{await invoke("narrator_generate",{system:"Reply with one word.",user:"Ready?"});}catch{/* warmup only: first real tile still gets the long grace */}nativeReady=true;setStatus("ready",1,"ready (native)");return true;})();
  return loading.then(()=>true).catch((e:any)=>{console.error("[narrator] native load failed",e);loading=null;setStatus("failed",progress,"bundled model or llama-server not found; authored text will be used");return false;});}
 if(engine){setStatus("ready",1,"ready");return Promise.resolve(true);}
 loading??=(async()=>{
  setStatus("preparing",0,"downloading / loading model");
  const mod:any=await loadWebllm();
  const eng=await mod.CreateMLCEngine(MODEL_ID,{initProgressCallback:(r:any)=>setStatus("preparing",typeof r?.progress==="number"?r.progress:progress,String(r?.text??"downloading / loading model"))});
  engine=eng;setStatus("ready",1,"ready");return eng;
 })();
 return loading.then(()=>true).catch((e:any)=>{console.error("[narrator] load failed",e);loading=null;setStatus("failed",progress,"could not load ("+String(e?.message??e).slice(0,160)+"); authored text will be used");return false;});
}
/** Successful generations this session; the first gets a long
 * grace (VRAM/model load can take a minute, later tiles <2s). */
let generationsCompleted=0;
export async function narrate(f:SceneFacts):Promise<string>{
 if(!Settings.aiNarrator)return f.canned;
 loadNarratorCache(); const hit=cache.get(f.key); if(hit){emitWriting("used",f.place);return hit;}
 const invoke=nativeInvoke();
 if(invoke&&!nativeReady){console.log("[narrator] fell back on "+f.place+": native engine not ready ("+state+")");emitWriting("fallback",f.place);void prepareNarrator();return f.canned;}
 if(!invoke&&!engine){console.log("[narrator] fell back on "+f.place+": engine not ready ("+state+")");emitWriting("fallback",f.place);void prepareNarrator();return f.canned;}
 emitWriting("writing",f.place);
 const graceMs=generationsCompleted===0?180000:30000;
 try{
  const p=buildPrompt(f);
  const gen=invoke?invoke("narrator_generate",{system:p.system,user:p.user}).then((t:any)=>String(t??""))
   :engine.chat.completions.create({messages:[{role:"system",content:p.system},{role:"user",content:p.user}],temperature:0.8,top_p:0.9,max_tokens:220}).then((r:any)=>String(r?.choices?.[0]?.message?.content??""));
  const text=String(await Promise.race([gen,new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),graceMs))])).trim();
  generationsCompleted++;
  const reason=validateReason(text,f);
  if(reason!==null){console.log("[narrator] fell back on "+f.place+": validation rejected ("+reason+")");emitWriting("fallback",f.place);return f.canned;}
  cacheSet(f.key,text);emitWriting("used",f.place);return text;
 }catch(e:any){const msg=String(e?.message??e);console.log("[narrator] fell back on "+f.place+": "+(msg==="timeout"?"timeout after "+(graceMs/1000)+"s":"engine error ("+msg.slice(0,160)+")"));emitWriting("fallback",f.place);return f.canned;}
}
export const narratorCacheSize=()=>cache.size;
