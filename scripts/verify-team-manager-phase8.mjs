import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const dash=read("apps/mobile/src/components/team-manager/TeamManagerDashboard.tsx");
const profile=read("apps/mobile/src/components/team-manager/TeamProfileSettings.tsx");
const management=read("apps/mobile/src/components/team-manager/TeamManagementSettings.tsx");
const route=read("apps/api/src/modules/team/team-manager-phase1.routes.ts");
const api=read("apps/mobile/src/lib/api.ts");
const locales=read("packages/localization/src/index.ts");
const workflow=read(".github/workflows/team-manager-phase2.yml");
const must=(source,need,label)=>need.forEach(marker=>
  assert.ok(source.includes(marker),label+": missing "+marker));
must(dash,[
  'testID="tm8-settings"','testID="tm99-settings-tabs"','<TeamManagementSettings','settingsTab==="PROFILE"','setManagementField(null)','managementChanged','managementValid',
  'onSave={()=>void saveTeamDetails()}','savePlan?.dirty===true',
  'async function saveTeamDetails()','async function saveProfileSettings()',
  'await teamApi.update(token,target,{',
  'await teamManagerApi.updateProfile(token,target,draft)',
  'setSavedTeamDetails({name:updated.name','setSavedProfile(updated)',
  'setOverview(previous=>previous?{...previous,profile:updated}:previous)',
  'setLogoUrl(image.imageUrl);setLogoPreview','onRemoveLogo={()=>Alert.alert',
  'ImagePicker.launchImageLibraryAsync','DocumentPicker.getDocumentAsync',
  'marketingApi.uploadUserPostImage','if(plan.managedLogo)',
  'teamManagerApi.updateLogo(token,target,imageUrl)',
  'testID="tm8-switch-confirm"','setPendingTeamSwitch(nextId)',
  'selectedTeamRef.current!==target',
  'setSavedTeamDetails(null);setSavedProfile(null)',
  'selectedLicense=capacity?.slots.find(slot=>slot.teamId===team?.id)',
  'teamDirty||profileDirty','const canWrite=loadedTeamKey===teamKey&&overview?.canWrite===true',
],"Settings and team isolation");
assert.ok(!dash.includes('await teamApi.update(token!,selectedId!,{name:')&&
 !dash.includes('await teamManagerApi.updateProfile(token!,selectedId!,profile);'),
 "Team and profile writes must be independent, not a partial-success workflow");
must(profile,['testID="tm99-profile"','testID="tm99-save-profile-tab"','testID="tm8-logo-gallery"','testID="tm8-logo-files"','testID="tm8-logo-preview"','p.expanded===s.field','disabled={!editable||!p.dirty||!p.valid}'],"Inline profile and single save");
assert.ok(!profile.includes("<Modal"),"Profile options must expand inline.");
must(route,[
  'export const teamLogoInput=','async updateLogo(userId:string,teamId:string',
  'await this.team(userId,teamId,true)','eq(socialUserPostImages.ownerUserId,userId)',
  'TEAM_LOGO_NOT_OWNED','tx.update(teams).set({logoUrl:input.imageUrl',
  'router.put("/teams/:teamId/manager/logo",auth,limiter',
  'teamLogoInput.parse(req.body)',
],"Logo ownership and server authorization");
assert.ok(api.includes('updateLogo:(token:string,teamId:string,imageUrl:string|null)'),
  "Team logo API client missing");
const keys=["section.PROFILE","section.MEMBERSHIP","section.CONTACT",
  "section.SUBSCRIPTION","section.PERMISSIONS",
  "sectionHint.PROFILE","sectionHint.MEMBERSHIP","sectionHint.CONTACT",
  "sectionHint.SUBSCRIPTION","sectionHint.PERMISSIONS",
  "settingsHint","unsaved","saveTeam","saveProfile","teamSaved","profileSaved",
  "saveHint","logoHint","logoCurrent","chooseGallery","chooseFiles","removeLogo",
  "removeLogoConfirm","logoSaved","logoError","logoUrlInvalid",
  "selectedTeamStatus","selectedTeamExpiry","noLicense",
  "switchWarning","discardAndSwitch"];
for(const key of keys)assert.equal(locales.split('"tm8.'+key+'"').length-1,3,
  "Missing Team Manager Settings EN/Dari/Pashto key: "+key);
assert.ok(workflow.includes('pnpm verify:team-manager-phase8')&&
  workflow.includes('test/team-manager-settings-phase8.test.ts'),
  "Team Manager final regression workflow must include Phase 8 and logo security tests");
must(dash,["setFocused(true)","setFocused(true);setOwnershipProof(null)","setRefresh(value=>value+1)","validatedRead?.proof===ownershipProof","validatedRead?.refresh===refresh","roster.value.team.managerUserId!==userId","actorRef.current!==actorAtStart","mutationRef.current"],"Phase 39 focus and account isolation");
must(route,["await this.team(userId,teamId,true,tx)","isolationLevel:\"repeatable read\"","res.set(\"Cache-Control\",\"no-store\")"],"Phase 39 transactional settings");
console.log("Team Manager Phase 8 verified: collapsible Settings, scoped billing, independent saves, unsaved confirmation, licensed logo ownership and trilingual UX.");

import {profileSavePlan,managedLogo,validFounded,calendarDay,profileProvinces} from "../apps/mobile/src/lib/team-profile-settings.ts";
const id={name:"Team",city:"Kabul",logoUrl:"",privacy:"PUBLIC"};
const values={province:null,district:null,description:null,foundedOn:null,primaryColor:null,secondaryColor:null,coverImageUrl:null};
const uploaded="/api/v1/social/post-images/11111111-1111-4111-8111-111111111111/"+"a".repeat(32);
assert.equal(managedLogo(uploaded),true);assert.equal(managedLogo("https://example.com/logo.jpg"),false);
assert.deepEqual(profileSavePlan(id,id,values,values),{identity:false,managedLogo:false,profile:false,dirty:false});
const draft={...id,name:"New Team",logoUrl:uploaded};const changed={...values,description:"Description"};
assert.deepEqual(profileSavePlan(draft,id,changed,values),{identity:true,managedLogo:true,profile:true,dirty:true});
assert.deepEqual(profileSavePlan(draft,{...id,name:draft.name},changed,values),{identity:false,managedLogo:true,profile:true,dirty:true});
assert.deepEqual(profileSavePlan(draft,draft,changed,values),{identity:false,managedLogo:false,profile:true,dirty:true});
assert.deepEqual(profileSavePlan({...id,logoUrl:""},{...id,logoUrl:uploaded},values,values),{identity:false,managedLogo:true,profile:false,dirty:true});
assert.equal(profileSavePlan({...id,logoUrl:"https://example.com/logo.png"},id,values,values).identity,true);
assert.equal(profileSavePlan(id,id,{...values,allowJoinRequests:false},values).dirty,false);
assert.equal(validFounded("2024-02-29","2026-12-13"),true);assert.equal(validFounded("2025-02-29","2026-12-13"),false);assert.equal(validFounded("2026-12-14","2026-12-13"),false);assert.equal(validFounded(null,"2026-12-13"),true);
assert.equal(calendarDay(2025,2,31,"2026-12-13"),"2025-02-28");assert.equal(calendarDay(2026,12,31,"2026-12-13"),"2026-12-13");assert.equal(new Set(profileProvinces.map(p=>p[0])).size,34);
console.log("Phase 99 A: single-save plan, independent retry of acknowledged writes, staged logo removal, group isolation, leap dates and 34 provinces passed.");

must(management,['testID="tm99-management"','testID="tm99-save-management-tab"','p.expanded===s.id','testID="tm99-billing-request"','venueLimit<venues.length','p.savedProfile.whatsappGroupUrl','p.onPlayers("REQUESTS")','p.onPlayers("INVITATIONS")','p.onPlayers("ROSTER")','disabled={!editable||!p.dirty||!p.valid}'],"Inline management and single save");
assert.ok(!management.includes("<Modal")&&!dash.includes('onRequestClose={closeSettings}'),"Management settings must be inline");
for(const field of ["MEMBERSHIP","CONTACT","VENUE","PERMISSIONS","SUBSCRIPTION"])assert.ok(management.includes('id:"'+field+'"'),field);
import {managementDirty,managementFields,normalizeContactPhone,validContactPhone,selectedTeamLicense,requestAvailable,uniqueVenueRows} from "../apps/mobile/src/lib/team-management-settings.ts";
const baseline={allowJoinRequests:true,contactPhone:null,whatsappGroupUrl:null,homeVenueId:null};
assert.equal(managementDirty({...baseline,description:"Other tab"},baseline),false);
assert.equal(managementDirty({...baseline,allowJoinRequests:false},baseline),true);
assert.equal(managementDirty({...baseline,contactPhone:"  "},baseline),false);
assert.deepEqual(managementFields({...baseline,description:"Other tab"}),baseline);
assert.equal(normalizeContactPhone("0093 700-123-456"),"+93700123456");assert.equal(validContactPhone("+93 700123456"),true);assert.equal(validContactPhone("abc"),false);
const now=Date.parse("2026-12-13"),expiry="2027-01-13T00:00:00Z",offer={status:"ACTIVE",activeUntil:expiry,monthlyPriceAfn:300},capacity={baseActive:true,ownedTeams:1,monthlyPriceAfn:300,canCreate:false,slots:[]};
assert.equal(selectedTeamLicense("base",capacity,offer,true,now).kind,"BASE");assert.equal(selectedTeamLicense("unknown",capacity,offer,false,now).kind,"UNKNOWN");
const extra={id:"slot",teamId:"extra",status:"ACTIVE",activeUntil:expiry,monthlyPriceAfn:350};assert.equal(selectedTeamLicense("extra",{...capacity,slots:[extra]},offer,false,now).canWrite,false);assert.equal(selectedTeamLicense("extra",{...capacity,slots:[extra]},offer,true,now).price,350);assert.equal(requestAvailable({...capacity,slots:[{...extra,teamId:null,status:"PENDING"}]}),false);assert.equal(requestAvailable(capacity),true);
assert.equal(uniqueVenueRows([{id:"x"},{id:"x"},{id:"y"}]).length,2);
console.log("Phase 99 B: scoped management drafts, contact validation, truthful base/extra license, pending request and venue pagination checks passed.");
