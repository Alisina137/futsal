import {describe,expect,it} from "vitest";
import {mayShowFormerTeam} from "../src/modules/team/public-player-career.js";
import {preferencesSchema} from "../src/modules/team/player-dashboard-phase1.routes.js";
describe("Phase 96 public career privacy",()=>{
 it("requires explicit consent for actual former memberships",()=>{const date=new Date();expect(mayShowFormerTeam(false,"ACTIVE",null)).toBe(true);expect(mayShowFormerTeam(false,"REMOVED",date)).toBe(false);expect(mayShowFormerTeam(true,"REMOVED",date)).toBe(true);expect(mayShowFormerTeam(true,"REMOVED",null)).toBe(false);expect(mayShowFormerTeam(true,"PENDING",date)).toBe(false);});
 it("validates consent as a strict boolean rather than coercing strings",()=>{expect(preferencesSchema.parse({publicCareerDetails:true})).toEqual({publicCareerDetails:true});expect(preferencesSchema.safeParse({publicCareerDetails:"false"}).success).toBe(false);});
});