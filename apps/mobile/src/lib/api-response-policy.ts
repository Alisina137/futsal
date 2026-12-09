import {authResponseSchema,userDtoSchema,adminAnalyticsResponseSchema,adminBillingReportSchema,bookingDtoSchema,venueAvailabilityResponseSchema} from "@leaguekick/contracts";

/** Critical contracts and request method policy, shared by the API transport. */
export function validCriticalResponse(path:string,body:unknown,method:string){
  const pathname=path.split("?")[0];
  if(["/api/v1/auth/register","/api/v1/auth/login","/api/v1/auth/refresh"].includes(pathname??""))return authResponseSchema.safeParse(body).success;
  if(pathname==="/api/v1/users/me")return userDtoSchema.safeParse((body as {user?:unknown})?.user).success;
  if(pathname==="/api/v1/admin/analytics")return adminAnalyticsResponseSchema.safeParse(body).success;
  if(pathname==="/api/v1/admin/billing/report")return adminBillingReportSchema.safeParse(body).success;
  if(pathname?.startsWith("/api/v1/venues/")&&pathname.endsWith("/availability"))return venueAvailabilityResponseSchema.safeParse(body).success;
  if(pathname==="/api/v1/bookings"&&method==="POST")return bookingDtoSchema.safeParse((body as {booking?:unknown})?.booking).success;
  return true;
}
export function isSafeRead(init: RequestInit) {
  const method = (init.method ?? "GET").toUpperCase();
  return method === "GET" || method === "HEAD";
}

