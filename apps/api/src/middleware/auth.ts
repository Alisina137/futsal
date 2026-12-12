import { enforceScopedRoute, requireBrowserScope } from "../modules/auth/platform-session.js";
import type { UserRole } from "@leaguekick/contracts";
import type { NextFunction, Request, Response } from "express";
import { errors } from "../lib/errors.js";
import type { TokenService } from "../modules/auth/token.service.js";

// Owner routes are mounted in several routers. Verify once per request, never across requests.
const verified=new WeakMap<Request,{tokens:TokenService;header:string}>();
export function requireAuth(tokens: TokenService) {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      const header = request.headers.authorization;
      if (!header?.startsWith("Bearer ")) throw errors.unauthorized();
      const prior=verified.get(request);
      if(prior?.tokens!==tokens||prior.header!==header||!request.auth){
        request.auth = await tokens.verifyAccessToken(header.slice(7));
        verified.set(request,{tokens,header});
      }
      requireBrowserScope(request.auth!.clientPlatform,request.get("origin"));
      enforceScopedRoute(request.auth!,request.originalUrl);
      if(request.auth!.roles.includes("VENUE_STAFF")&&request.originalUrl.split("?")[0]!.replace(/\/+$/,"").toLowerCase()==="/api/v1/users/me"&&request.method!=="GET")throw errors.forbidden("STAFF_PROFILE_RESTRICTED","Staff credentials are managed through the staff account workflow.");
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(role: UserRole) {
  return (request: Request, _response: Response, next: NextFunction) => {
    if (!request.auth?.roles.includes(role)) {
      next(errors.forbidden("ROLE_REQUIRED", `The ${role} role is required.`));
      return;
    }
    if(role==="PLATFORM_ADMIN"&&request.auth.clientPlatform!=="WEB"){
      next(errors.forbidden("PLATFORM_ROUTE_DENIED","Platform administration requires a web-scoped session."));
      return;
    }
    next();
  };
}
