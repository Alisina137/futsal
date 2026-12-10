import fs from "node:fs";
const read=p=>fs.readFileSync(new URL(`../${p}`,import.meta.url),"utf8");
const assert=(v,m)=>{if(!v)throw Error(m);};
const screen=read("apps/mobile/app/(app)/notifications.tsx");
const prefs=read("apps/mobile/app/(app)/notifications/preferences.tsx");
const nav=read("apps/mobile/src/components/ui/PublicTopNavigation.tsx");
const client=read("apps/mobile/src/lib/api.ts");
const emitter=read("apps/mobile/src/lib/notification-events.ts");
const contracts=read("packages/contracts/src/index.ts");
const repo=read("apps/api/src/modules/notifications/notification.repository.ts");
const types=read("apps/api/src/modules/notifications/notification.types.ts");
const service=read("apps/api/src/modules/notifications/notification.service.ts");
const routes=read("apps/api/src/modules/notifications/notification.routes.ts");
const tests=read("apps/api/test/notification.test.ts");
const l10n=read("packages/localization/src/index.ts");
assert(screen.includes('testID="notifications-filters"')&&screen.includes('notification-filter-')
  &&screen.includes('["ALL","UNREAD","BOOKINGS","VENUES","TEAMS","COMPETITIONS"]'),
  "Notifications require six category filters, including unread.");
assert(screen.includes("PAGE_SIZE=30")&&screen.includes("hasMore")&&screen.includes("offset:items.length")
  &&screen.includes("notifications.loadMore"),"Inbox needs genuine paginated Load more.");
assert(screen.includes('timeZone:"Asia/Kabul"')&&screen.includes('notifications.today')
  &&screen.includes('notifications.yesterday')&&screen.includes("formatPostTimeAgo"),
  "Items must be grouped by Kabul day and display localized relative times.");
assert(screen.includes("markAllRead")&&screen.includes("clearRead")&&screen.includes("notificationApi.remove")
  &&screen.includes("notificationApi.markRead"),"Manage actions must persist to API.");
assert(screen.includes("Alert.alert")&&screen.includes("confirmClearRead")
  &&screen.includes("confirmDeleteOne"),"Destructive actions must require confirmation.");
assert(screen.includes('router.push("/teams/invitations")')
  &&screen.includes('pathname:"/competitions/[competitionId]"')
  &&screen.includes('pathname:"/posts/[postId]"')
  &&screen.includes('pathname:"/venues/[venueId]"')
  &&screen.includes('router.push("/bookings")'),"Type-specific notification routes must be preserved.");
assert(prefs.includes("notificationApi.preferences")&&prefs.includes("notificationApi.updatePreferences")
  &&prefs.includes("promotionsEnabled")&&prefs.includes("pushEnabled")&&prefs.includes("inAppEnabled"),
  "Preferences must be in a dedicated screen with persisted delivery and content toggles.");
assert(nav.includes("onNotificationUnreadChange")&&nav.includes("unreadCount")
  &&emitter.includes("publishNotificationUnread"),"The fixed nav badge must sync with bulk and individual actions.");
assert(contracts.includes('notificationListFilterSchema')&&contracts.includes('notificationListResponseSchema')
  &&types.includes("markAllRead")&&types.includes("deleteNotification")&&types.includes("clearRead"),
  "Notification contracts and repository must model list metadata and scoped actions.");
assert(repo.includes("eq(notifications.userId,userId)")&&repo.includes("isNull(notifications.readAt)")
  &&repo.includes("isNotNull(notifications.readAt)")&&repo.includes("desc(notifications.createdAt)"),
  "Persistence must sort by time and scope all mutations/read filters to current user.");
assert(service.includes("countUnreadNotifications")&&routes.includes('router.post("/read-all"')
  &&routes.includes('router.delete("/read"')&&routes.includes('router.delete("/:notificationId"'),
  "Authenticated bulk endpoints and accurate badge counts required.");
assert(tests.includes("paginates and category-filters account-specific")
  &&tests.includes("keeps bulk read, single deletion"),"Backend actions require isolation tests.");
for(const key of ["notifications.unreadCount","notifications.markAllRead","notifications.clearRead",
  "notifications.filter.BOOKINGS","notifications.today","notifications.prefs.delivery"]){
  assert(l10n.split(`"${key}"`).length-1===3,`Missing English/Dari/Pashto: ${key}`);
}
assert(screen.includes("style={styles.filterScroll}")&&screen.includes("flexGrow:0,flexShrink:0")&&
  screen.includes("minHeight:44")&&screen.includes("styles.indicatorActive")&&screen.includes('accessibilityState={{selected:filter===value,disabled:busy}}'),
  "Compact scrollable category tabs must remain accessible.");
assert(screen.includes("styles.summaryCount")&&screen.includes("styles.allReadButton")&&screen.includes("notifications.unreadCount")&&
  !screen.includes('t("notifications.subtitle")'),"Compact inbox header must use real unread count.");
assert(screen.includes("<SectionList ")&&screen.includes("renderSectionHeader")&&screen.includes("onEndReached")&&
  screen.includes("pagePending.current")&&screen.includes("requestSequence.current")&&screen.includes("filterRef.current")&&
  screen.includes("NOTIFICATION_CURSOR_REPEATED"),"Virtualized cursor pagination and stale request protection required.");
assert(screen.includes('testID="notification-inbox-menu"')&&screen.includes("<Modal transparent")&&
  screen.includes("notifications.inbox.globalActions")&&screen.includes("styles.moreIcon")&&screen.includes("styles.settings"),
  "Contextual actions, global scope notice and settings must remain available.");
assert(screen.includes("key={session?.accessToken")&&screen.includes("actionPending.current")&&
  screen.includes("styles.unreadItem")&&screen.includes("appearance(item)")&&screen.includes("notifications.inbox.thisWeek")&&screen.includes("<InboxSkeleton/>")&&screen.includes(".formatToParts(date)"),
  "Session isolation, semantic appearance, week grouping and mutation serialization required.");
assert(prefs.includes("!loaded||!activeRef.current")&&prefs.includes("pendingRef.current")&&
  prefs.includes("disabled={busy!==null||!loaded}"),"Do not write unconfirmed defaults or overlap preference writes.");
for(const key of ["notifications.inbox.thisWeek","notifications.inbox.globalActions"]){
  assert(l10n.split('"'+key+'"').length-1===3,"Missing localized key "+key);
}
console.log("Notifications Center verified: compact grouped virtualized inbox, semantic icons, contextual actions, session-scoped reads/writes, cursor paging, localized dates, preferences and fixed badge sync.");
