import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {z} from "zod";
import {
  adminAnnouncementCreateSchema,adminDeliveryRetrySchema,adminModerationActionSchema,
  adminModerationKindSchema,adminPhase6PageSchema,adminReportCreateSchema,
  adminReportReviewSchema,adminReportTargetSchema,supportTicketCreateSchema,
  supportTicketMessageSchema,supportTicketUpdateSchema,
} from "@leaguekick/contracts";
import {requireAuth,requireRole} from "../../middleware/auth.js";
import type {TokenService} from "../auth/token.service.js";
import type {AdminTrustService} from "./admin-trust.service.js";
import type {AuthService} from "../auth/auth.service.js";
const uid=z.string().uuid();
const page=adminPhase6PageSchema;
const eventPage=z.coerce.number().int().min(1).max(100000).default(1);
const limiter=rateLimit({windowMs:60_000,limit:8,standardHeaders:"draft-8",legacyHeaders:false,keyGenerator:req=>req.auth!.userId});
const moderateKind=adminModerationKindSchema.or(z.literal("USER"));
const cancel=z.object({reason:z.string().trim().min(3).max(500)}).strict();

const privacyPassword=z.object({password:z.string().min(1).max(256)}).strict();
const privacyDeletion=privacyPassword.extend({confirm:z.literal(true)}).strict();
export function createUserTrustRouter(service:AdminTrustService,tokens:TokenService,auth:AuthService){
  const r=Router();
  // The public exception is narrowly credential-verified and returns no tokens.
  const publicDeletionLimiter=rateLimit({windowMs:10*60_000,limit:5,standardHeaders:"draft-8",legacyHeaders:false});
  const publicDeletionSchema=z.object({identifier:z.string().trim().min(3).max(320),password:z.string().min(1).max(256),confirm:z.literal(true)}).strict();
  r.post("/public/account-deletion",publicDeletionLimiter,async(req,res,next)=>{
    try{
      res.set("Cache-Control","no-store");
      const {identifier,password}=publicDeletionSchema.parse(req.body);
      const actor=await auth.verifyPublicDeletionCredentials(identifier,password);
      res.status(202).json(await service.requestPrivacyDeletion(actor));
    }catch(e){next(e);}
  });
  r.use(requireAuth(tokens));
  r.use("/privacy",(_req,res,next)=>{res.set("Cache-Control","no-store");next();});
  // Account-scoped password-attempt limit is independent of ordinary support actions.
  const privacyLimiter=rateLimit({windowMs:10*60_000,limit:8,standardHeaders:"draft-8",legacyHeaders:false,keyGenerator:req=>req.auth!.userId});
  r.get("/privacy",async(req,res,next)=>{
    try{res.set("Cache-Control","no-store").json(await service.privacyStatus(req.auth!.userId));}
    catch(e){next(e);}
  });
  r.post("/privacy/export",privacyLimiter,async(req,res,next)=>{
    try{const {password}=privacyPassword.parse(req.body);
      const user=await auth.verifyPrivacyIdentity(req.auth!.userId,password);
      res.set("Cache-Control","no-store").json(await service.privacyExport(user.id,user));}
    catch(e){next(e);}
  });
  r.post("/privacy/deletion",privacyLimiter,async(req,res,next)=>{
    try{const {password}=privacyDeletion.parse(req.body);
      const user=await auth.verifyPrivacyIdentity(req.auth!.userId,password,true);
      res.status(202).json(await service.requestPrivacyDeletion(user.id));}
    catch(e){next(e);}
  });
  r.post("/privacy/revoke-sessions",privacyLimiter,async(req,res,next)=>{
    try{const {password}=privacyPassword.parse(req.body);
      const user=await auth.verifyPrivacyIdentity(req.auth!.userId,password);
      await service.revokePrivacySessions(user.id);res.status(204).send();}
    catch(e){next(e);}
  });
  r.get("/reports",async(req,res,next)=>{
    try{res.json(await service.myReports(req.auth!.userId,page.parse(req.query)));}catch(e){next(e);}
  });
  r.post("/reports",limiter,async(req,res,next)=>{
    try{res.status(201).json(await service.submitReport(req.auth!.userId,
      adminReportCreateSchema.parse(req.body)));}
    catch(e){next(e);}
  });
  r.get("/tickets",async(req,res,next)=>{
    try{res.json(await service.tickets(page.parse(req.query),req.auth!.userId));}
    catch(e){next(e);}
  });
  r.post("/tickets",limiter,async(req,res,next)=>{
    try{res.status(201).json(await service.createTicket(req.auth!.userId,
      supportTicketCreateSchema.parse(req.body)));}
    catch(e){next(e);}
  });
  r.get("/tickets/:id",async(req,res,next)=>{
    try{res.json(await service.ticketDetail(uid.parse(req.params.id),req.auth!.userId,false,eventPage.parse(req.query.eventPage)));}
    catch(e){next(e);}
  });
  r.post("/tickets/:id/replies",limiter,async(req,res,next)=>{
    try{
      const id=uid.parse(req.params.id),input=supportTicketMessageSchema.parse(req.body);
      res.json(await service.replyTicket(req.auth!.userId,id,input.note));
    }catch(e){next(e);}
  });
  return r;
}
export function createAdminTrustRouter(service:AdminTrustService,tokens:TokenService){
  const r=Router();
  r.use(requireAuth(tokens),requireRole("PLATFORM_ADMIN"));
  r.get("/moderation/inventory",async(req,res,next)=>{
    try{res.json(await service.moderation(page.parse(req.query)));}
    catch(e){next(e);}
  });
  r.post("/moderation/:kind/:id",async(req,res,next)=>{
    try{
      const kind=moderateKind.parse(req.params.kind);
      const id=uid.parse(req.params.id);
      const {action,reason}=adminModerationActionSchema.parse(req.body);
      await service.moderate(req.auth!.userId,kind,id,action,reason);
      res.json({updated:true});
    }catch(e){next(e);}
  });
  r.get("/reports",async(req,res,next)=>{
    try{res.json(await service.reports(page.parse(req.query)));}
    catch(e){next(e);}
  });
  r.patch("/reports/:id",async(req,res,next)=>{
    try{
      const id=uid.parse(req.params.id),{status,note,expectedUpdatedAt}=adminReportReviewSchema.parse(req.body);
      res.json({item:await service.reviewReport(req.auth!.userId,id,status,note,expectedUpdatedAt)});
    }catch(e){next(e);}
  });
  r.get("/support/tickets",async(req,res,next)=>{
    try{res.json(await service.tickets(page.parse(req.query)));}
    catch(e){next(e);}
  });
  r.get("/support/tickets/:id",async(req,res,next)=>{
    try{res.json(await service.ticketDetail(uid.parse(req.params.id),req.auth!.userId,true,eventPage.parse(req.query.eventPage)));}
    catch(e){next(e);}
  });
  r.patch("/support/tickets/:id",async(req,res,next)=>{
    try{
      const id=uid.parse(req.params.id),input=supportTicketUpdateSchema.parse(req.body);
      res.json({item:await service.updateTicket(req.auth!.userId,id,input)});
    }catch(e){next(e);}
  });
  r.post("/support/tickets/:id/replies",async(req,res,next)=>{
    try{
      const id=uid.parse(req.params.id),{note}=supportTicketMessageSchema.parse(req.body);
      res.json(await service.replyTicket(req.auth!.userId,id,note,true));
    }catch(e){next(e);}
  });
  r.get("/announcements",async(req,res,next)=>{
    try{res.json(await service.listAnnouncements(page.parse(req.query)));}
    catch(e){next(e);}
  });
  r.post("/announcements",async(req,res,next)=>{
    try{
      const input=adminAnnouncementCreateSchema.parse(req.body);
      res.status(201).json({item:await service.announce(req.auth!.userId,input)});
    }catch(e){next(e);}
  });
  r.post("/announcements/:id/cancel",async(req,res,next)=>{
    try{
      const {reason}=cancel.parse(req.body);
      await service.cancelAnnouncement(req.auth!.userId,uid.parse(req.params.id),reason);
      res.json({cancelled:true});
    }catch(e){next(e);}
  });
  r.post("/announcements/process-due",async(req,res,next)=>{
    try{await service.processDueAsAdmin(req.auth!.userId);res.json({processed:true});}
    catch(e){next(e);}
  });
  r.get("/delivery-health",async(req,res,next)=>{
    try{res.json(await service.deliveries(page.parse(req.query)));}
    catch(e){next(e);}
  });
  r.post("/delivery-health/:id/requeue",async(req,res,next)=>{
    try{
      const {reason}=adminDeliveryRetrySchema.parse(req.body);
      await service.requeuePush(req.auth!.userId,uid.parse(req.params.id),reason);
      res.json({queued:true});
    }catch(e){next(e);}
  });
  return r;
}
