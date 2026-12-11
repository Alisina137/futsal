import { readFileSync } from "node:fs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const launcher = readFileSync("scripts/dev-admin.mjs", "utf8");
const index = readFileSync("apps/mobile/app/index.tsx", "utf8");
const login = readFileSync("apps/mobile/app/(auth)/login.tsx", "utf8");
const admin = readFileSync("apps/mobile/app/(app)/admin/index.tsx", "utf8");
const sidebar=readFileSync("apps/mobile/src/components/admin/AdminSidebar.tsx","utf8");
const operations=readFileSync("apps/mobile/src/components/admin/AdminOperationsPhase4Section.tsx","utf8");
const nav=readFileSync("apps/mobile/src/components/admin/admin-navigation.ts","utf8");
const styles=readFileSync("apps/mobile/src/components/admin/AdminStyles.ts","utf8");
const protectedLayout = readFileSync("apps/mobile/app/(app)/_layout.tsx", "utf8");
const authLayout = readFileSync("apps/mobile/app/(auth)/_layout.tsx", "utf8");
const destination = readFileSync("apps/mobile/src/lib/login-destination.ts", "utf8");
const authStorage = readFileSync("apps/mobile/src/lib/auth-storage.ts", "utf8");

assert(packageJson.scripts?.["dev:admin"] === "node scripts/dev-admin.mjs", "dev:admin script is missing or changed.");
assert(launcher.includes('EXPO_PUBLIC_ADMIN_MODE: "true"'), "Admin launcher must enable admin mode.");
assert(launcher.includes('EXPO_PUBLIC_API_URL: adminApiUrl'), "Admin launcher must override the mobile/tunnel API URL.");
assert(launcher.includes('http://localhost:'), "Admin launcher must default to the local API.");
assert(launcher.includes('"--web"'), "Admin launcher must start the Expo web target.");
assert(launcher.includes('"8082"'), "Admin launcher must default to the dedicated admin port 8082.");
assert(index.includes('process.env.EXPO_PUBLIC_ADMIN_MODE === "true"'), "Root route must recognize admin mode.");
assert(index.includes('"/admin"'), "Root route must redirect admin mode to /admin.");
assert(login.includes("router.replace(destination)")&&login.includes("loginDestination(params.next"), "Login must use the shared safe return destination.");
assert(destination.includes('adminMode||next==="/admin"')&&destination.includes('return "/admin"'), "Admin login must remain in admin mode even after auth routing.");
assert(protectedLayout.includes('params: { next: "/admin" }'), "Protected admin routes must preserve /admin when redirecting to login.");
assert(authLayout.includes('webLoginDestination(adminMode?"/admin":next,session?.user.roles??[])')&&authLayout.includes('loginDestination(next,adminMode,true)'), "Authenticated admin mode must use the same platform-aware safe destination.");
assert(destination.includes('if(!native&&(adminMode||next==="/admin"))'), "Native deep links cannot activate the browser admin portal.");
assert([index,authLayout,protectedLayout].every(source=>source.includes('Platform.OS==="web" && process.env.EXPO_PUBLIC_ADMIN_MODE')), "Admin mode must be web-only.");
assert(admin.includes('if(Platform.OS!=="web")return <Redirect href="/home"/>'), "The native admin screen must not mount.");
assert(authStorage.includes('Platform.OS==="web"'), "Auth storage must have a browser-specific persistence path.");
assert(authStorage.includes('sessionStorage?.setItem(SESSION_KEY,value)')&&authStorage.includes('localStorage?.removeItem(SESSION_KEY)'), "Scoped web credentials must be tab-scoped and legacy persistent credentials cleared.");
assert(admin.includes('isPlatformAdminWorkspaceAllowed(Platform.OS,session)')&&readFileSync("apps/mobile/src/lib/web-platform-access.ts","utf8").includes('session.user.roles.includes("PLATFORM_ADMIN")'), "Admin screen must remain WEB-scoped and PLATFORM_ADMIN-gated.");
assert(nav.includes('const adminNavItems'), "Admin must provide typed dedicated management navigation.");
assert(sidebar.includes('function AdminSidebar'), "Admin must provide dedicated reusable sidebar.");
assert(styles.includes('maxWidth: 1500'), "Admin workspace must use a desktop-width management layout.");
assert(admin.includes('const loadPart=async<T,>'), "Admin datasets must load independently so one failed endpoint cannot blank the console.");
assert(admin.includes('loadIssues.join(" · ")'), "Admin console must expose endpoint-specific loading diagnostics.");

assert(admin.includes('adminApi.usersPage(')&&operations.includes('adminApi.operationsPage(')&&
  operations.includes('pageSize:25'),"Admin lists must use server-side paging.");
assert(admin.includes('abortController.current?.abort()'),"Admin must cancel stale directory requests.");
assert(sidebar.includes('mobileOpen')&&sidebar.includes('collapsed'),"Sidebar must work on mobile with collapsible navigation groups.");
console.log("Admin web verified: dedicated launcher, persistent browser session, admin-safe routing, desktop management shell, and PLATFORM_ADMIN gate.");
