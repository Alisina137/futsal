import {describe,expect,it} from "vitest";
import {ownerDesktopGroups,ownerDesktopItems,ownerDesktopItemForPath,ownerDesktopLayout} from "../../mobile/src/lib/owner-desktop-navigation.ts";
import {webProtectedDestination} from "../../mobile/src/lib/web-platform-access.ts";
describe("Phase 77 owner workspace",()=>{
 it("uses a wide shell only on supported browser widths",()=>{
  expect(ownerDesktopLayout(1023,true).wide).toBe(false);
  expect(ownerDesktopLayout(1024,true)).toEqual({wide:true,sidebarWidth:224});
  expect(ownerDesktopLayout(1440,true)).toEqual({wide:true,sidebarWidth:260});
  expect(ownerDesktopLayout(1440,false).wide).toBe(false);
  expect(ownerDesktopLayout(1440,true,1.6).wide).toBe(false);
 });
 it("uses unique real owner routes, never community or admin routes",()=>{
  expect(ownerDesktopGroups).toHaveLength(3);
  expect(new Set(ownerDesktopItems.map(x=>x.href)).size).toBe(ownerDesktopItems.length);
  for(const item of ownerDesktopItems){
    expect(ownerDesktopItemForPath(item.href).key).toBe(item.key);
    expect(webProtectedDestination(item.href,["VENUE_OWNER"])).toBeNull();
    expect(webProtectedDestination(item.href,["COMPETITION_ADMIN"])).toBe("/dashboard");
    expect(webProtectedDestination(item.href,["PLATFORM_ADMIN"])).toBe("/dashboard");
    expect(webProtectedDestination(item.href,["PLAYER"])).toBe("/login");
  }
 });
 it("selects parent for deep detail routes",()=>{
  expect(ownerDesktopItemForPath("/owner/booking-series?id=a").key).toBe("bookings");
  expect(ownerDesktopItemForPath("/owner/competitions/a/manage").key).toBe("competitions");
  expect(ownerDesktopItemForPath("/owner/timetable/edit").key).toBe("weekly");
  expect(ownerDesktopItemForPath("/owner/timetable/exception").key).toBe("exceptions");
  expect(ownerDesktopItemForPath("/owner/posts/create").key).toBe("posts");
 });
});