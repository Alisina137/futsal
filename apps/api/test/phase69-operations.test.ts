import {describe,it,expect,vi} from "vitest";
import {createWorkerLoop} from "../src/operations/worker-loop.js";
import {createHttpTelemetry,safeRequestPath} from "../src/operations/telemetry.js";
import {createReceiptTracker} from "../src/operations/push-receipts.js";
describe("Phase 69 operational reliability",()=>{
 it("serializes worker ticks, drains on shutdown and tracks health",async()=>{
  let now=0;let finish!:()=>void;
  const task=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
  const emit=vi.fn();const loop=createWorkerLoop("media",task,60000,()=>now,emit);
  const a=loop.tick(),b=loop.tick();expect(a).toBe(b);await Promise.resolve();expect(task).toHaveBeenCalledTimes(1);
  now=100;finish();await a;expect(loop.snapshot()).toMatchObject({state:"HEALTHY",runs:1,skipped:1,lastDurationMs:100});
  now=200000;expect(loop.snapshot().state).toBe("STALE");
  await loop.stop();await loop.tick();expect(task).toHaveBeenCalledTimes(1);expect(loop.snapshot().state).toBe("STOPPED");
 });
 it("reports failures without raw exception text and recovers",async()=>{
  let fail=true;const emit=vi.fn();const loop=createWorkerLoop("campaigns",async()=>{if(fail)throw Error("private secret");},60000,()=>0,emit);
  await loop.tick();expect(loop.snapshot()).toMatchObject({state:"DEGRADED",failures:1});
  expect(JSON.stringify(emit.mock.calls)).not.toContain("private secret");
  fail=false;await loop.tick();expect(loop.snapshot().state).toBe("HEALTHY");
 });
 it("uses bounded aggregate metrics and rejects unknown path values",()=>{
  const metrics=createHttpTelemetry();metrics.observe(200,99);metrics.observe(503,10001);metrics.abort();
  expect(metrics.snapshot()).toMatchObject({requests:2,serverErrors:1,aborted:1,latencyBuckets:[1,0,0,0,0,1]});
  expect(safeRequestPath("/secret/abc",undefined,"")).toBe("/unmatched");
  expect(safeRequestPath("/api/v1/users/secret","/users/:id","/api/v1")).toBe("/api/v1/users/:id");
 });
 it("emits bounded window alerts once per threshold per window",()=>{
  let now=0;const emit=vi.fn();const metrics=createHttpTelemetry(()=>now,emit);
  for(let i=0;i<15;i++)metrics.observe(i<4?503:200,i<5?4000:100);
  expect(emit).toHaveBeenCalledTimes(2);
  expect(metrics.snapshot().window).toMatchObject({requests:15,serverErrors:4,slowRequests:5,errorAlert:true,slowAlert:true});
  now=300000;metrics.observe(200,10);
  expect(metrics.snapshot().window).toMatchObject({requests:1,serverErrors:0,errorAlert:false,slowAlert:false});
 });
 it("waits for receipts, distinguishes provider rejection and expires missing receipts",async()=>{
  let now=0;
  const send=vi.fn(async(_ids:string[])=>({"ticket-good":{status:"ok" as const},"ticket-bad":{status:"error" as const,details:{error:"DeviceNotRegistered"}}}));
  const emit=vi.fn();const tracker=createReceiptTracker(send,()=>now,emit);
  tracker.accept("ticket-good");tracker.accept("ticket-bad");tracker.accept("ticket-missing");tracker.accept(undefined);
  await tracker.poll();expect(send).not.toHaveBeenCalled();now=900000;await tracker.poll();
  expect(tracker.snapshot()).toMatchObject({providerAccepted:1,providerRejected:1,unregistered:1,pending:1,unknown:1});
  expect(JSON.stringify(emit.mock.calls)).not.toContain("ticket-good");
  now=24*3600000;await tracker.poll();expect(tracker.snapshot()).toMatchObject({pending:0,unknown:2});
 });
 it("does not discard pending receipts on lookup failure",async()=>{
  let now=0;const tracker=createReceiptTracker(async()=>{throw Error("secret");},()=>now,()=>{});
  tracker.accept("ticket-1");now=900000;await tracker.poll();expect(tracker.snapshot()).toMatchObject({pending:1,lookupFailures:1,providerAccepted:0});
 });
});
