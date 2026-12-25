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
