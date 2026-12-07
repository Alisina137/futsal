import {describe,it,expect,vi} from "vitest";
import request from "supertest";
import {createApp,type AppDependencies} from "../src/app.js";
import {verifyGroupFRelease} from "../src/group-f-release.js";
const deps=()=>({
  authService:{},tokenService:{},competitionService:{},refereeService:{},refereePhase2:{},
  refereeCareer:{},bookingService:{},teamManagerPhase2:{},teamManagerPhase3:{},
  playerDashboardPhase2:{},playerDashboardPhase3:{},notificationService:{},
  appVersion:"0123456789ab",readinessCheck:vi.fn(async()=>{}),groupFReadiness:vi.fn(async()=>{}),
} as unknown as AppDependencies);
describe("Group F release gate",()=>{
  it("checks all declared dependencies and returns only public release identity",async()=>{
    const d=deps();
    const res=await request(createApp(d)).get("/release/group-f");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({service:"futsal-api",status:"ready",version:"0123456789ab",phase:55});
    expect(d.readinessCheck).toHaveBeenCalledOnce();expect(d.groupFReadiness).toHaveBeenCalledOnce();
  });
  it("fails closed when a required service is missing",async()=>{
    const d=deps();delete d.refereeCareer;
    const res=await request(createApp(d)).get("/release/group-f");
    expect(res.status).toBe(503);expect(res.body.status).toBe("not_ready");
    expect(d.groupFReadiness).not.toHaveBeenCalled();
  });
  it("does not leak database error details",async()=>{
    const d=deps();d.groupFReadiness=async()=>{throw Error("private database detail");};
    const res=await request(createApp(d)).get("/release/group-f");
    expect(res.status).toBe(503);expect(JSON.stringify(res.body)).not.toContain("private");
  });
  it("uses only fixed read-only zero-row probes and propagates failure",async()=>{
    const q=vi.fn(async(_sql:string)=>({}));
    await verifyGroupFRelease(q);
    expect(q.mock.calls.length).toBeGreaterThanOrEqual(11);
    for(const [sql] of q.mock.calls)expect(sql).toMatch(/^select [a-z_,]+ from [a-z_]+ limit 0$/);
    await expect(verifyGroupFRelease(async()=>{throw Error("missing schema");})).rejects.toThrow("missing schema");
  });
});
