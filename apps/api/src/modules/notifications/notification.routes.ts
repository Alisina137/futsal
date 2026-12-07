import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  notificationPreferencesUpdateSchema,
  notificationListFilterSchema,
  pushDeviceRegisterRequestSchema,
} from "@leaguekick/contracts";
import { requireAuth } from "../../middleware/auth.js";
import type { TokenService } from "../auth/token.service.js";
import type { NotificationService } from "./notification.service.js";

const routeIdSchema = z.string().uuid();
const unregisterSchema = z.object({ expoPushToken: z.string().trim().min(20).max(220) });

export function createNotificationRouter(notifications: NotificationService, tokens: TokenService) {
  const router = Router();
  router.use(requireAuth(tokens));

  const writeLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });

  // Small authenticated live badge endpoint: never loads notification content.
  router.get("/venues/:venueId",async(request,response,next)=>{
    try{
      const venueId=routeIdSchema.parse(request.params.venueId);
      const page=z.coerce.number().int().min(1).max(500).default(1).parse(request.query.page);
      const limit=z.coerce.number().int().min(1).max(25).default(12).parse(request.query.limit);
      response.json(await notifications.venueNotifications(request.auth!.userId,venueId,page,limit));
    }catch(error){next(error);}
  });

  router.get("/push/:notificationId",async(request,response,next)=>{
    try{response.setHeader("Cache-Control","no-store");response.json({notification:await notifications.pushNotification(request.auth!.userId,routeIdSchema.parse(request.params.notificationId))});}catch(error){next(error);}
  });
  router.get("/unread-count",async(request,response,next)=>{
    try{response.json(await notifications.unreadCount(request.auth!.userId));}
    catch(error){next(error);}
  });

  router.get("/", async (request,response,next)=>{
    try{
      const query=z.object({
        filter:notificationListFilterSchema.default("ALL"),
        limit:z.coerce.number().int().min(1).max(100).default(30),
        offset:z.coerce.number().int().min(0).max(10000).default(0),
        cursor:z.string().max(256).optional(),
      }).parse(request.query);
      response.json(await notifications.list(request.auth!.userId,query.filter,query.limit,query.offset,query.cursor));
    }catch(error){next(error);}
  });

  router.post("/read-all",writeLimiter,async(request,response,next)=>{
    try{response.json(await notifications.markAllRead(request.auth!.userId));}
    catch(error){next(error);}
  });

  router.delete("/read",writeLimiter,async(request,response,next)=>{
    try{response.json(await notifications.clearRead(request.auth!.userId));}
    catch(error){next(error);}
  });

  router.delete("/:notificationId",writeLimiter,async(request,response,next)=>{
    try{
      const id=routeIdSchema.parse(request.params.notificationId);
      response.json(await notifications.deleteNotification(request.auth!.userId,id));
    }catch(error){next(error);}
  });

  router.post("/:notificationId/read", writeLimiter, async (request, response, next) => {
    try {
      const notificationId = routeIdSchema.parse(request.params.notificationId);
      response.json({ notification: await notifications.markRead(request.auth!.userId, notificationId) });
    } catch (error) { next(error); }
  });

  router.get("/preferences", async (request, response, next) => {
    try { response.json({ preferences: await notifications.getPreferences(request.auth!.userId) }); }
    catch (error) { next(error); }
  });

  router.patch("/preferences", writeLimiter, async (request, response, next) => {
    try {
      const input = notificationPreferencesUpdateSchema.parse(request.body);
      response.json({ preferences: await notifications.updatePreferences(request.auth!.userId, input) });
    } catch (error) { next(error); }
  });

  router.post("/devices", writeLimiter, async (request, response, next) => {
    try {
      const input = pushDeviceRegisterRequestSchema.parse(request.body);
      await notifications.registerDevice(request.auth!.userId, input,request.auth!.sessionId);
      response.status(204).send();
    } catch (error) { next(error); }
  });

  router.post("/devices/unregister", writeLimiter, async (request, response, next) => {
    try {
      const input = unregisterSchema.parse(request.body);
      await notifications.unregisterDevice(request.auth!.userId, input.expoPushToken,request.auth!.sessionId);
      response.status(204).send();
    } catch (error) { next(error); }
  });

  return router;
}
