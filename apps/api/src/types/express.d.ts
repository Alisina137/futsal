import type { ClientPlatform } from "@leaguekick/contracts/platform-access";
import type { UserRole } from "@leaguekick/contracts";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; roles: UserRole[]; sessionId?:string; clientPlatform?:ClientPlatform };
    }
  }
}

export {};
