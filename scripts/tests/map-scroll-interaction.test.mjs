import {test} from "node:test";
import assert from "node:assert/strict";
import {createScrollInteractionLock} from "../../apps/mobile/src/lib/scroll-interaction-lock.ts";
test("one gesture locks once; final release restores scrolling",()=>{
 const events=[],lock=createScrollInteractionLock(v=>events.push(v)),map=Symbol();
 lock(map,true);lock(map,true);lock(map,false);lock(map,false);
 assert.deepEqual(events,[true,false]);
});
test("independent gesture owners cannot unlock one another",()=>{
 const events=[],lock=createScrollInteractionLock(v=>events.push(v)),a=Symbol(),b=Symbol();
 lock(a,true);lock(b,true);lock(a,false);assert.deepEqual(events,[true]);
 lock(b,false);assert.deepEqual(events,[true,false]);
});
test("a late release after cancellation never locks the page",()=>{
 const events=[],lock=createScrollInteractionLock(v=>events.push(v)),a=Symbol();
 lock(a,false);lock(a,true);lock(a,false);lock(a,false);lock(a,true);lock(a,false);
 assert.deepEqual(events,[true,false,true,false]);
});
