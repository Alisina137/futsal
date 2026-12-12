import type {StaffAccessService} from "../owner/staff-access.routes.js";
import {errors} from "../../lib/errors.js";
import { requireBrowserScope } from "./platform-session.js";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  loginRequestSchema,
  staffFirstLoginSchema,
  emailVerificationRequestSchema,
  emailVerificationConfirmSchema,
  logoutRequestSchema,
  passwordResetCompleteSchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
  adminRoleSubscriptionActivationRequestSchema,
  paidRoleSchema,
  paidRolePriceUpdateSchema,
  roleSubscriptionRequestSchema,
  refreshRequestSchema,
  registerRequestSchema,
} from "@leaguekick/contracts";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import type { TokenService } from "./token.service.js";
import type { AuthService } from "./auth.service.js";

export function createAuthRouter(auth: AuthService, tokens: TokenService,staff?:StaffAccessService) {
  const router = Router();
  const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
  const resetLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });
  const emailLimiter = rateLimit({ windowMs:10 * 60_000, limit:8, standardHeaders:"draft-8", legacyHeaders:false });
  router.use(limiter);

  router.post("/register", async (request, response, next) => {
    try {
      const input = registerRequestSchema.parse(request.body);
      requireBrowserScope(input.clientPlatform,request.get("origin"));
      response.status(201).json(await auth.register(input, request.get("user-agent") ?? undefined));
    } catch (error) { next(error); }
  });

  router.get("/role-subscriptions", requireAuth(tokens), async (request, response, next) => {
    try {
      response.set("Cache-Control","no-store").json({ offers: await auth.roleSubscriptions(request.auth!.userId) });
    } catch (error) { next(error); }
  });

  router.post("/role-subscriptions/:role/request", requireAuth(tokens), async (request, response, next) => {
    try {
      const role = paidRoleSchema.parse(request.params.role);
      const input = roleSubscriptionRequestSchema.parse(request.body ?? {});
      response.status(202).json({ offer: await auth.requestRoleSubscription(request.auth!.userId, role, input) });
    } catch (error) { next(error); }
  });

  router.post("/staff-first-login",resetLimiter,async(request,response,next)=>{
    try{
      response.set("Cache-Control","no-store, private");
      if(!staff||request.get("origin")!==undefined)throw errors.forbidden("PLATFORM_ROLE_DENIED","Use the mobile app.");
      const input=staffFirstLoginSchema.parse(request.body);
      await staff.complete(input);
      response.status(204).send();
    }catch(error){next(error);}
  });

  router.post("/login", async (request, response, next) => {
    try {
      const input = loginRequestSchema.parse(request.body);
      requireBrowserScope(input.clientPlatform,request.get("origin"));
      await staff?.checkPending(input.identifier,input.password,input.clientPlatform);
      response.json(await auth.login(input, request.get("user-agent") ?? undefined));
    } catch (error) { next(error); }
  });

  router.post("/email-verification/request", requireAuth(tokens), emailLimiter, async (request,response,next)=>{
    try {
      const input=emailVerificationRequestSchema.parse(request.body);
      response.json(await auth.requestEmailVerification(request.auth!.userId,input));
    } catch(error){next(error);}
  });

  router.post("/email-verification/confirm", requireAuth(tokens), emailLimiter, async (request,response,next)=>{
    try {
      const input=emailVerificationConfirmSchema.parse(request.body);
      response.json(await auth.confirmEmailVerification(request.auth!.userId,input,request.auth!.clientPlatform));
    } catch(error){next(error);}
  });

  router.post("/password-reset/request", resetLimiter, async (request, response, next) => {
    try {
      const input = passwordResetRequestSchema.parse(request.body);
      response.json(await auth.requestPasswordReset(input));
    } catch (error) { next(error); }
  });

  router.post("/password-reset/verify", resetLimiter, async (request, response, next) => {
    try {
      const input = passwordResetVerifySchema.parse(request.body);
      response.json(await auth.verifyPasswordReset(input));
    } catch (error) { next(error); }
  });

  router.post("/password-reset/complete", resetLimiter, async (request, response, next) => {
    try {
      const input = passwordResetCompleteSchema.parse(request.body);
      await auth.completePasswordReset(input);
      response.status(204).send();
    } catch (error) { next(error); }
  });

  router.post("/refresh", async (request, response, next) => {
    try {
      const input = refreshRequestSchema.parse(request.body);
      requireBrowserScope(input.clientPlatform,request.get("origin"));
      response.json(await auth.refresh(input.refreshToken,input.clientPlatform));
    } catch (error) { next(error); }
  });

  router.post("/logout", async (request, response, next) => {
    try {
      const input = logoutRequestSchema.parse(request.body);
      const header=request.headers.authorization;
      await auth.logout(input.refreshToken,header?.startsWith("Bearer ")?header.slice(7):undefined);
      response.status(204).send();
    } catch (error) { next(error); }
  });

  return router;
}


export function createRoleSubscriptionAdminRouter(auth: AuthService, tokens: TokenService) {
  const router = Router();
  router.use(requireAuth(tokens), requireRole("PLATFORM_ADMIN"));

  router.get("/role-subscription-prices",async(_request,response,next)=>{
    try{response.set("Cache-Control","no-store").json({prices:await auth.adminPaidRolePrices()});}catch(error){next(error);}
  });
  router.put("/role-subscription-prices/:role",async(request,response,next)=>{
    try{
      const role=paidRoleSchema.parse(request.params.role);
      const input=paidRolePriceUpdateSchema.parse(request.body);
      response.json({prices:await auth.updatePaidRolePrice(request.auth!.userId,role,input.monthlyPriceAfn,input.expectedMonthlyPriceAfn)});
    }catch(error){next(error);}
  });

  router.get("/role-subscriptions", async (_request, response, next) => {
    try {
      response.json({ subscriptions: await auth.adminRoleSubscriptions() });
    } catch (error) { next(error); }
  });

  router.post("/role-subscriptions/:userId/:role/activate", async (request, response, next) => {
    try {
      const role = paidRoleSchema.parse(request.params.role);
      const input = adminRoleSubscriptionActivationRequestSchema.parse(request.body ?? {});
      response.json({
        user: await auth.activatePaidRoleSubscription(
          request.auth!.userId,
          request.params.userId!,
          role,
          input,
        ),
      });
    } catch (error) { next(error); }
  });

  return router;
}
