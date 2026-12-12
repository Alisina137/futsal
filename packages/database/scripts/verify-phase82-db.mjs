import assert from "node:assert/strict";
import pg from "pg";
const url=process.env.DATABASE_URL;
if(process.env.CI!=="true"||process.env.NODE_ENV!=="test"||!url||new URL(url).hostname!=="127.0.0.1"||new URL(url).pathname!=="/futsal_ci")throw Error("Disposable local CI database required");
const pool=new pg.Pool({connectionString:url});
const client=await pool.connect();
try {
  await client.query("BEGIN");
  const prices=await client.query("SELECT role::text,monthly_price_afn FROM paid_role_prices ORDER BY role::text");
  assert.deepEqual(prices.rows,[{role:"COMPETITION_ADMIN",monthly_price_afn:500},{role:"TEAM_MANAGER",monthly_price_afn:300},{role:"VENUE_OWNER",monthly_price_afn:1000}]);
  const {rows:[user]}=await client.query("INSERT INTO users(display_name,username,username_normalized,password_hash) VALUES ('Phase 82 synthetic','phase82staff','phase82staff','synthetic-not-a-login-hash') RETURNING id");
  await client.query("INSERT INTO role_subscriptions(user_id,role,monthly_price_afn) VALUES ($1,'COMPETITION_ADMIN',500)",[user.id]);
  const {rows:[subscription]}=await client.query("SELECT status,monthly_price_afn FROM role_subscriptions WHERE user_id=$1",[user.id]);
  assert.deepEqual(subscription,{status:"PENDING",monthly_price_afn:500});
  assert.equal((await client.query("SELECT count(*)::int AS n FROM user_roles WHERE user_id=$1",[user.id])).rows[0].n,0);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM paid_entitlement_payments WHERE user_id=$1",[user.id])).rows[0].n,0);
  await client.query("SAVEPOINT invalid_role");
  await assert.rejects(client.query("INSERT INTO role_subscriptions(user_id,role,monthly_price_afn) VALUES ($1,'VENUE_STAFF',500)",[user.id]),{code:"23514"});
  await client.query("ROLLBACK TO SAVEPOINT invalid_role");
  await client.query("SAVEPOINT invalid_price");
  await assert.rejects(client.query("UPDATE paid_role_prices SET monthly_price_afn=0 WHERE role='COMPETITION_ADMIN'"),{code:"23514"});
  await client.query("ROLLBACK TO SAVEPOINT invalid_price");
  const {rows:[owner]}=await client.query("INSERT INTO users(display_name,username,username_normalized,password_hash) VALUES ('Phase 82 synthetic owner','phase82owner','phase82owner','synthetic-not-a-login-hash') RETURNING id");
  const {rows:[venue]}=await client.query("INSERT INTO venues(owner_user_id,name,public_phone,province,city,address) VALUES ($1,'Phase 82','0700000000','Kabul','Kabul','Synthetic') RETURNING id",[owner.id]);
  const {rows:[staff]}=await client.query("INSERT INTO venue_staff_memberships(venue_id,user_id,created_by_user_id) VALUES ($1,$2,$3) RETURNING status,permissions,must_change_credentials",[venue.id,user.id,owner.id]);
  assert.deepEqual(staff,{status:"PENDING",permissions:[],must_change_credentials:true});
  await client.query("SAVEPOINT invalid_status");
  await assert.rejects(client.query("UPDATE venue_staff_memberships SET status='INVALID' WHERE user_id=$1",[user.id]),{code:"23514"});
  await client.query("ROLLBACK TO SAVEPOINT invalid_status");
  await client.query("SAVEPOINT invalid_permissions");
  await assert.rejects(client.query("UPDATE venue_staff_memberships SET permissions='{}'::jsonb WHERE user_id=$1",[user.id]),{code:"23514"});
  await client.query("ROLLBACK TO SAVEPOINT invalid_permissions");
  await client.query("ROLLBACK");
  console.log("Phase 82 subscription and staff storage constraints passed; all synthetic writes rolled back.");
} finally {
  try {await client.query("ROLLBACK");} finally {client.release();await pool.end();}
}
