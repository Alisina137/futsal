// Run inside the selected EAS environment, never print any environment value.
const raw=process.env.EXPO_PUBLIC_API_URL?.trim();
let valid=false;
try{const u=new URL(raw??"");valid=u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==="/"&&!["localhost","127.0.0.1","[::1]"].includes(u.hostname);}catch{}
if(!valid){console.error("Release blocked: configure a public HTTPS EXPO_PUBLIC_API_URL in the selected EAS environment.");process.exit(1);}
console.log("Public HTTPS API origin preflight passed.");
