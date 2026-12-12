import {describe,expect,it} from "vitest";
import {parseMonthlyPrice,isPaidRolePriceCatalog} from "../../mobile/src/lib/paid-role-pricing.js";
import {paidRolePriceUpdateSchema} from "@leaguekick/contracts";
describe("Phase 84 subscription price editor",()=>{
 it("validates whole AFN prices and supports Dari/Pashto digits",()=>{
  for(const v of ["500","۵۰۰","٥٠٠"," 500 "])expect(parseMonthlyPrice(v)).toBe(500);
  for(const v of ["0","-1","1.5","1e3","1000001","","500AFN","Infinity"])expect(parseMonthlyPrice(v)).toBeNull();
  expect(parseMonthlyPrice("1000000")).toBe(1000000);
 });
 it("fails closed on incomplete or invalid price catalogs",()=>{
  expect(isPaidRolePriceCatalog({VENUE_OWNER:1000,TEAM_MANAGER:300,COMPETITION_ADMIN:500})).toBe(true);
  expect(isPaidRolePriceCatalog({VENUE_OWNER:1000,TEAM_MANAGER:300})).toBe(false);
  expect(isPaidRolePriceCatalog({VENUE_OWNER:1000,TEAM_MANAGER:300,COMPETITION_ADMIN:"500"})).toBe(false);
 });
 it("validates compare-and-set price inputs",()=>{
  expect(paidRolePriceUpdateSchema.parse({monthlyPriceAfn:550,expectedMonthlyPriceAfn:500})).toEqual({monthlyPriceAfn:550,expectedMonthlyPriceAfn:500});
  expect(paidRolePriceUpdateSchema.safeParse({monthlyPriceAfn:550,expectedMonthlyPriceAfn:0}).success).toBe(false);
 });
});
