import test from "node:test"; import assert from "node:assert";
import { buildPrompt, validate, narrate, narratorStatus } from "../src/game/narrator/Narrator.js";
import { Settings } from "../src/util/Settings.js";
const facts={key:"t",place:"Forge",kind:"town",canned:"The forge glows warmly in the square.",exits:["south"],present:["Ben"],items:[]};
test("prompt fences facts",()=>{const p=buildPrompt(facts);assert.match(p.system,/ONLY/);assert.match(p.user,/Ben/);});
test("validate rejects invented exit/secret",()=>{assert.equal(validate("You see a secret door to the north, glowing faintly in the warm forge light.",facts),false);assert.equal(validate("The forge glows warmly, and Ben watches the coals with practiced calm.",facts),true);});
test("off by default canned",async()=>{Settings.aiNarrator=false;assert.equal(await narrate(facts),facts.canned);});
test("status hidden-state off; on but not ready is non-blocking canned",async()=>{Settings.aiNarrator=false;assert.equal(narratorStatus().state,"off");Settings.aiNarrator=true;assert.equal(await narrate(facts),facts.canned);assert.notEqual(narratorStatus().state,"ready");Settings.aiNarrator=false;});
import { validateReason, onNarratorWriting } from "../src/game/narrator/Narrator.js";
test("validateReason names the rejection",()=>{
 assert.match(validateReason("You stand in the bustling town square, hammering echoing all around you now.",{...facts,canned:"Ben's forge: hearth, anvil, racks of iron."})??"",/town square/);
 assert.match(validateReason("short",facts)??"",/too short/);
 assert.equal(validateReason("The forge glows warmly, and Ben watches the coals with practiced calm.",facts),null);
});
test("writing overlay events fire on fallback",async()=>{
 const seen:string[]=[]; const off=onNarratorWriting((s)=>seen.push(s));
 Settings.aiNarrator=true; await narrate({...facts,key:"overlay-test"}); off(); Settings.aiNarrator=false;
 assert.deepEqual(seen,["fallback"]);
});
import { npcFact } from "../src/game/narrator/Narrator.js";
test("npcFact states personhood, role, canonical pronouns",()=>{
 assert.equal(npcFact("Lamp"),"Lamp the Drunk (a person, he/him)");
 assert.equal(npcFact("Wickhin"),"Wickhin the Retrainer (a person, they/them)");
 assert.equal(npcFact("Rose"),"Rose the Merchant (a person, she/her)");
 const p=buildPrompt({...facts,present:[npcFact("Wickhin")]});
 assert.match(p.user,/Wickhin the Retrainer \(a person, they\/them\)/);
 assert.match(p.system,/pronouns given/);
});
test("validation rejects misgendering a present NPC",()=>{
 const wick={...facts,place:"Wickhin's Retraining Shop",canned:"Twelve class banners hang at exactly the same height.",present:[npcFact("Wickhin")]};
 assert.match(validateReason("Wickhin, a bespectacled woman, looks up from the ledger in her hand, concentration on her face.",wick)??"",/misgendered Wickhin/);
 assert.equal(validateReason("Wickhin looks up from their ledger, banners at exactly the same height behind them.",wick),null);
 const ben={...facts,present:[npcFact("Ben")]};
 assert.match(validateReason("Ben looks up from her work at the anvil, hammer paused in her hand.",ben)??"",/misgendered Ben/);
 assert.equal(validateReason("Ben looks up from his work at the anvil, hammer paused, appraising your gear.",ben),null);
 // Dressing person of another gender in the scene is allowed.
 assert.equal(validateReason("Ben hammers at the anvil while a woman sweeps the step outside, her broom swishing in the dawn quiet.",ben),null);
});
test("validation rejects Lamp as furniture, Mousey as rodent",()=>{
 const lamp={...facts,place:"Flower Garden",canned:"Raised beds and a worn bench anchor the flower garden.",present:[npcFact("Lamp")]};
 assert.match(validateReason("A lamp, removed only for a brief moment to rest, now sleeps with his hat over his face and one boot off.",lamp)??"",/Lamp the Drunk \(a person/);
 assert.equal(validateReason("Lamp the Drunk sleeps on the garden bench, his hat over his face and one boot off.",lamp),null);
 const mousey={...facts,place:"The Church",canned:"A small stone church with warm windows.",present:[npcFact("Mousey")]};
 assert.match(validateReason("A tiny mouse in a robe sweeps the church steps with short, thorough strokes.",mousey)??"",/Mousey/);
 assert.equal(validateReason("Mousey the Cleric sweeps the steps, her holy symbol catching the fading light.",mousey),null);
});
test("validation fences named animals and invented creatures, dressing allowed",()=>{
 const square={...facts,place:"Town Square",canned:"The fountain mostly works, which the town counts as character.",present:[]};
 assert.match(validateReason("Major is on patrol, occasionally pausing to glance around the square at the fountain.",square)??"",/Major/);
 assert.equal(validateReason("Pigeons strut about on the statue's shoulders, engaged in their nightly parliament.",square),null);
 const north={...facts,place:"North Street",canned:"A worn hollow in the dust mid-street is shaped exactly like a sleeping dog.",present:[]};
 assert.match(validateReason("A dog sleeps in the middle of the street, its presence a comforting constant amid the worn stones.",north)??"",/invented dog/);
 const woods={...facts,place:"Woods Edge",canned:"Shade, birdsong, and a path that thinks about continuing.",present:[]};
 assert.match(validateReason("A kobold's escaped form darts across the ground, its beady eyes fixed on some unseen threat.",woods)??"",/invented kobold/);
 const alley={...facts,place:"The Alley",canned:"The alley keeps its own counsel.",present:["Major the cat (an animal, here on this tile)"]};
 assert.equal(validateReason("Major the alley cat watches you with professional curiosity, his eyes fixed on yours.",alley),null);
 const well={...facts,place:"The Well",canned:"Rope, bucket, and patience: the town's oldest machine.",present:[]};
 assert.equal(validateReason("A woman with her dark hair tied back sweeps the cobblestone path with a gentle rhythm at dawn.",well),null);
});
