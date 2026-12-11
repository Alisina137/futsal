// Only known internal destinations can be selected by a login query parameter.
// The server continues to enforce every protected route's authorization.
export function loginDestination(next:unknown,adminMode:boolean,native=false):"/admin"|"/home"|"/account-deletion" {
 if(!native&&(adminMode||next==="/admin"))return "/admin";
 if(next==="/account-deletion")return "/account-deletion";
 return "/home";
}
