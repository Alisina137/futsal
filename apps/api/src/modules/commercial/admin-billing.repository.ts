import type {Database} from "@leaguekick/database";
import {auditLogs,paidEntitlementPayments,subscriptionPayments} from "@leaguekick/database";
import {and,desc,eq} from "drizzle-orm";
import {lockBillingAccounts} from "../billing/subscription-lifecycle.js";
import {sql} from "drizzle-orm";
import type {AdminBillingFilters,AdminBillingReceipt,AdminBillingSummary,AdminBillingReconcile} from "@leaguekick/contracts";
import {adminBillingReceiptSchema,adminBillingSummarySchema} from "@leaguekick/contracts";
import {errors} from "../../lib/errors.js";

/** Three manual-receipt sources. No booking GMV, free trials, requests, or
 * unverified historic paid-role activations are counted as received cash. */
const base=sql`
WITH raw_receipts AS (
 SELECT sp.id, 'VENUE'::text AS kind,sp.venue_id AS "targetId",
        v.name::text AS "accountName",'Venue subscription'::text AS description,
        sp.amount_afn AS "amountAfn",sp.status::text AS status,
        sp.provider::text AS provider,sp.provider_reference AS "providerReference",
        sp.period_starts_at AS "periodStartsAt",sp.period_ends_at AS "periodEndsAt",
        sp.created_at AS "createdAt",sp.recorded_by_user_id AS "recordedByUserId",
        sp.voided_at AS "voidedAt"
 FROM subscription_payments sp INNER JOIN venues v ON v.id=sp.venue_id
 UNION ALL
 SELECT ep.id,ep.kind::text AS kind,ep.target_id AS "targetId",
        u.display_name::text AS "accountName",ep.role::text AS description,
        ep.amount_afn AS "amountAfn",ep.status::text AS status,
        ep.provider::text AS provider,ep.provider_reference AS "providerReference",
        ep.period_starts_at AS "periodStartsAt",ep.period_ends_at AS "periodEndsAt",
        ep.created_at AS "createdAt",ep.recorded_by_user_id AS "recordedByUserId",
        ep.voided_at AS "voidedAt"
 FROM paid_entitlement_payments ep INNER JOIN users u ON ep.user_id=u.id
), receipts AS (
 SELECT r.*, review.id AS "reviewId",review.created_at AS "reviewedAt",
 CASE WHEN review.id IS NULL THEN \'UNREVIEWED\' WHEN (review.metadata->>\'verifiedAmountAfn\')::integer=r."amountAfn" THEN \'MATCHED\' ELSE \'DISCREPANCY\' END AS "reconciliationState",
 (review.metadata->>\'verifiedAmountAfn\')::integer AS "verifiedAmountAfn"
 FROM raw_receipts r LEFT JOIN LATERAL (
   SELECT a.id,a.created_at,a.metadata FROM audit_logs a
   WHERE a.action=\'BILLING_RECEIPT_RECONCILED\' AND a.target_type=\'BILLING_RECEIPT\' AND a.target_id=r.id::text AND a.metadata->>\'kind\'=r.kind
   ORDER BY a.created_at DESC,a.id DESC LIMIT 1
 ) review ON true
)
`;
function scope(filters:AdminBillingFilters){
  const conditions=[sql`true`];
  if(filters.kind)conditions.push(sql`kind=${filters.kind}`);
  if(filters.status)conditions.push(sql`status=${filters.status}`);
  if(filters.reconciliation)conditions.push(sql`"reconciliationState"=${filters.reconciliation}`);
  if(filters.q){
    const q="%"+filters.q+"%";
    conditions.push(sql`("accountName" ILIKE ${q} OR description ILIKE ${q}
      OR "providerReference" ILIKE ${q} OR cast("targetId" AS text) ILIKE ${q} OR id::text ILIKE ${q})`);
  }
  if(filters.from)conditions.push(sql`"createdAt" >= ${new Date(filters.from+"T00:00:00+04:30")}`);
  if(filters.to)conditions.push(sql`"createdAt" < ${new Date(new Date(filters.to+"T00:00:00+04:30").getTime()+86400000)}`);
  return sql.join(conditions,sql` AND `);
}
type ReceiptRow=Omit<AdminBillingReceipt,"createdAt"|"periodStartsAt"|"periodEndsAt"|"voidedAt"> & {
  createdAt:Date|string;periodStartsAt:Date|string;periodEndsAt:Date|string;voidedAt:Date|string|null;
  reconciliationState:"UNREVIEWED"|"MATCHED"|"DISCREPANCY";reviewId:string|null;reviewedAt:Date|string|null;verifiedAmountAfn:number|null;
};
function dto(row:ReceiptRow):AdminBillingReceipt{
  return adminBillingReceiptSchema.parse({...row,
    amountAfn:Number(row.amountAfn),periodStartsAt:new Date(row.periodStartsAt).toISOString(),
    periodEndsAt:new Date(row.periodEndsAt).toISOString(),createdAt:new Date(row.createdAt).toISOString(),
    voidedAt:row.voidedAt==null?null:new Date(row.voidedAt).toISOString(),reconciliation:{state:row.reconciliationState,reviewId:row.reviewId,verifiedAmountAfn:row.verifiedAmountAfn,reviewedAt:row.reviewedAt==null?null:new Date(row.reviewedAt).toISOString()}});
}
function safeAfn(raw:unknown){const value=Number(raw??0);if(!Number.isSafeInteger(value))throw errors.conflict("BILLING_TOTAL_OVERFLOW","Select a smaller financial period.");return value;}
function csvCell(value:unknown){
  const raw=String(value??"").replace(/[\r\n]+/g," ");
  const safe=/^[\s]*[=+\-@]/.test(raw)?"'"+raw:raw;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export class DrizzleAdminBillingRepository{
  constructor(private readonly db:Database){}
  async list(filters:AdminBillingFilters){
    return this.db.transaction(tx=>new DrizzleAdminBillingRepository(tx as unknown as Database).listSnapshot(filters),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async listSnapshot(filters:AdminBillingFilters){
    const where=scope(filters);
    const [rows,totals]=await Promise.all([
      this.db.execute(sql`${base} SELECT * FROM receipts WHERE ${where}
        ORDER BY "createdAt" DESC,id DESC,kind ASC LIMIT ${filters.pageSize}
        OFFSET ${(filters.page-1)*filters.pageSize}`),
      this.db.execute(sql`${base} SELECT count(*)::int AS total FROM receipts WHERE ${where}`),
    ]);
    const total=Number(totals.rows[0]?.total??0);
    const items=rows.rows.map(row=>dto(row as unknown as ReceiptRow));
    return {items,total,page:filters.page,pageSize:filters.pageSize,
      hasMore:filters.page*filters.pageSize<total};
  }
  async summary(filters:AdminBillingFilters,now:Date):Promise<AdminBillingSummary>{
    return this.db.transaction(tx=>new DrizzleAdminBillingRepository(tx as unknown as Database).summarySnapshot(filters,now),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async report(filters:AdminBillingFilters,now:Date){
    return this.db.transaction(async tx=>{
      const scoped=new DrizzleAdminBillingRepository(tx as unknown as Database);
      const receipts=await scoped.listSnapshot(filters),summary=await scoped.summarySnapshot(filters,now);
      return {receipts,summary,generatedAt:now.toISOString()};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async summarySnapshot(filters:AdminBillingFilters,now:Date):Promise<AdminBillingSummary>{
    // Summary ignores kind/status/search but respects local-date financial period.
    // A selected RECORDED-only tab must not hide voided amounts from totals.
    const {from,to}=filters;
    const where=scope({page:1,pageSize:25,...(from?{from}:{}),...(to?{to}:{})});
    const [rows,pending,expiring,reconciliation]=await Promise.all([
      this.db.execute(sql`${base}
        SELECT kind,status,count(*)::int AS count,coalesce(sum("amountAfn"),0)::text AS amount
        FROM receipts WHERE ${where} GROUP BY kind,status`),
      this.db.execute(sql`SELECT
        (SELECT count(*)::int FROM role_subscriptions WHERE status='PENDING') AS roles,
        (SELECT count(*)::int FROM team_extra_subscriptions WHERE status='PENDING') AS extras`),
      this.db.execute(sql`SELECT
        (SELECT count(*)::int FROM venue_subscriptions WHERE status='ACTIVE'
          AND active_until > ${now} AND active_until <= ${new Date(now.getTime()+7*86400000)}) AS venues,
        (SELECT count(*)::int FROM role_subscriptions WHERE status='ACTIVE'
          AND active_until > ${now} AND active_until <= ${new Date(now.getTime()+7*86400000)}) AS roles,
        (SELECT count(*)::int FROM team_extra_subscriptions WHERE status='ACTIVE'
          AND active_until > ${now} AND active_until <= ${new Date(now.getTime()+7*86400000)}) AS extras`),
      this.db.execute(sql`${base} SELECT count(*) filter(where "reconciliationState"=\'UNREVIEWED\')::int AS unreviewed,count(*) filter(where "reconciliationState"=\'MATCHED\')::int AS matched,count(*) filter(where "reconciliationState"=\'DISCREPANCY\')::int AS discrepancy,coalesce(sum("amountAfn") filter(where "reconciliationState"=\'UNREVIEWED\'),0)::text AS unreviewed_amount,coalesce(sum("verifiedAmountAfn"::bigint-"amountAfn") filter(where "reconciliationState"=\'DISCREPANCY\'),0)::text AS difference FROM receipts WHERE ${where} AND status=\'RECORDED\'`),
    ]);
    const kinds=["VENUE","PAID_ROLE","EXTRA_TEAM"] as const;
    let recordedTotalAfn=0,voidedTotalAfn=0;
    const byKind=kinds.map(kind=>{
      const matched=rows.rows.filter(r=>r.kind===kind);
      const recorded=matched.find(r=>r.status==="RECORDED");
      const voided=matched.find(r=>r.status==="VOIDED");
      const recordedAfn=safeAfn(recorded?.amount);
      const voidedAfn=safeAfn(voided?.amount);
      recordedTotalAfn=safeAfn(recordedTotalAfn+recordedAfn);voidedTotalAfn=safeAfn(voidedTotalAfn+voidedAfn);
      return {kind,recordedAfn,recordedCount:Number(recorded?.count??0),
        voidedCount:Number(voided?.count??0)};
    });
    return adminBillingSummarySchema.parse({
      period:{...(from?{from}:{}),...(to?{to}:{})},
      recordedTotalAfn,voidedTotalAfn,byKind,
      attention:{
        pendingPaidRoles:Number(pending.rows[0]?.roles??0),
        pendingExtraTeams:Number(pending.rows[0]?.extras??0),
        expiringVenues7d:Number(expiring.rows[0]?.venues??0),
        expiringPaidRoles7d:Number(expiring.rows[0]?.roles??0),
        expiringExtraTeams7d:Number(expiring.rows[0]?.extras??0),
      },
      reconciliation:{unreviewedCount:Number(reconciliation.rows[0]?.unreviewed??0),matchedCount:Number(reconciliation.rows[0]?.matched??0),discrepancyCount:Number(reconciliation.rows[0]?.discrepancy??0),unreviewedAfn:safeAfn(reconciliation.rows[0]?.unreviewed_amount),differenceAfn:safeAfn(reconciliation.rows[0]?.difference)},
      scope:"MANUAL_RECORDED_RECEIPTS_ONLY",
      historicalCoverage:"ROLE_AND_EXTRA_TEAM_FROM_PHASE5_ONLY",
    });
  }
  async reconcile(actor:string,id:string,input:AdminBillingReconcile,now:Date){
    return this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actor);
      const [payment]=input.kind==="VENUE"?await tx.select({status:subscriptionPayments.status,amount:subscriptionPayments.amountAfn}).from(subscriptionPayments).where(eq(subscriptionPayments.id,id)).for("update").limit(1):await tx.select({status:paidEntitlementPayments.status,amount:paidEntitlementPayments.amountAfn}).from(paidEntitlementPayments).where(and(eq(paidEntitlementPayments.id,id),eq(paidEntitlementPayments.kind,input.kind))).for("update").limit(1);
      if(!payment)throw errors.badRequest("PAYMENT_NOT_FOUND","Payment record not found.");
      if(payment.status!=="RECORDED")throw errors.conflict("PAYMENT_ALREADY_VOIDED","Voided receipts cannot be reconciled.");
      const [prior]=await tx.select({id:auditLogs.id,createdAt:auditLogs.createdAt}).from(auditLogs).where(and(eq(auditLogs.action,"BILLING_RECEIPT_RECONCILED"),eq(auditLogs.targetType,"BILLING_RECEIPT"),eq(auditLogs.targetId,id),sql`${auditLogs.metadata}->>\'kind\'=${input.kind}`)).orderBy(desc(auditLogs.createdAt),desc(auditLogs.id)).limit(1);
      if((prior?.id??null)!==input.expectedReviewId)throw errors.conflict("RECONCILIATION_STALE","Receipt review changed. Reload before recording another review.");
      const state=payment.amount===input.verifiedAmountAfn?"MATCHED":"DISCREPANCY";
      const createdAt=new Date(Math.max(now.getTime(),(prior?.createdAt.getTime()??0)+1));
      const [event]=await tx.insert(auditLogs).values({actorUserId:actor,action:"BILLING_RECEIPT_RECONCILED",targetType:"BILLING_RECEIPT",targetId:id,metadata:{kind:input.kind,recordedAmountAfn:payment.amount,verifiedAmountAfn:input.verifiedAmountAfn,evidenceReference:input.evidenceReference,reason:input.reason,state},createdAt}).returning({id:auditLogs.id});
      return {state,reviewId:event!.id};
    });
  }
  async csv(filters:AdminBillingFilters){
    if(!filters.from||!filters.to||new Date(filters.to).getTime()-new Date(filters.from).getTime()>30*86400000)throw errors.badRequest("BILLING_EXPORT_PERIOD_REQUIRED","Choose a date range of at most 31 calendar days.");
    const where=scope(filters);
    const result=await this.db.execute(sql`${base} SELECT * FROM receipts WHERE ${where} ORDER BY "createdAt" DESC,id DESC,kind ASC LIMIT 1001`);
    if(result.rows.length>1000)throw errors.conflict("BILLING_EXPORT_TOO_LARGE","Shorten the financial period to export at most 1,000 receipts.");
    const header=["receiptId","kind","targetId","accountName","amountAfn","status","provider","providerReference","createdAt","periodStartsAt","periodEndsAt","voidedAt","reconciliationState","verifiedAmountAfn","reviewedAt"];
    return [header.map(csvCell).join(","),...result.rows.map(r=>{const row=dto(r as unknown as ReceiptRow);return [row.id,row.kind,row.targetId,row.accountName,row.amountAfn,row.status,row.provider,row.providerReference,row.createdAt,row.periodStartsAt,row.periodEndsAt,row.voidedAt,row.reconciliation?.state,row.reconciliation?.verifiedAmountAfn,row.reconciliation?.reviewedAt].map(csvCell).join(",");})].join("\r\n")+"\r\n";
  }
  async voidPaidReceipt(actorUserId:string,id:string,reason:string,now:Date){
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      const [payment]=await tx.select().from(paidEntitlementPayments)
        .where(eq(paidEntitlementPayments.id,id)).for("update").limit(1);
      if(!payment)throw errors.badRequest("PAYMENT_NOT_FOUND","Payment record not found.");
      if(payment.status!=="RECORDED")throw errors.conflict("PAYMENT_ALREADY_VOIDED","Receipt already voided.");
      await tx.update(paidEntitlementPayments).set({status:"VOIDED",voidedAt:now,
        voidedByUserId:actorUserId}).where(eq(paidEntitlementPayments.id,id));
      await tx.insert(auditLogs).values({actorUserId,
        action:"PAID_ENTITLEMENT_PAYMENT_VOIDED",targetType:"PAID_ENTITLEMENT_PAYMENT",
        targetId:id,metadata:{kind:payment.kind,reference:payment.providerReference,
          amountAfn:payment.amountAfn,reason,requiresEntitlementReview:true},createdAt:now});
    });
  }
}
