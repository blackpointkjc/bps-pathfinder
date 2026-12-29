import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync("base44/functions/ingestGractivecalls/entry.ts","utf8");
const body=source.slice(source.indexOf("function propertyNotificationRetryDue("),source.indexOf("async function recoverRecentPropertyNotifications("));
const context={Date,Number,String,gracUtc:value=>Date.parse(value)};
vm.createContext(context);vm.runInContext(body,context);
const now=Date.now(),iso=age=>new Date(now-age).toISOString();
const alert={created_date:iso(120000)};
const failed={status:"failed",provider:"microsoft_graph",recipient_email:"test@example.invalid",attempted_at:iso(310000),error:"Mail.Send not granted"};
test("recovery retries a missing attempt only after a grace period",()=>{
 assert.equal(context.propertyNotificationRetryDue({...alert,created_date:iso(5000)},[],now),false);
 assert.equal(context.propertyNotificationRetryDue(alert,[],now),true);
});
test("definite refusal is retried only after backoff; accepted or ambiguous mail is not",()=>{
 assert.equal(context.propertyNotificationRetryDue(alert,[{...failed,attempted_at:iso(20000)}],now),false);
 assert.equal(context.propertyNotificationRetryDue(alert,[failed],now),true);
 assert.equal(context.propertyNotificationRetryDue(alert,[{...failed,error:"Delivery state unknown: request timed out"}],now),false);
 assert.equal(context.propertyNotificationRetryDue(alert,[failed,{...failed,status:"sent"}],now),false);
});
test("the scheduled path retries fresh eligible notifications and persists send intent",()=>{
 assert.match(source,/waitUntil\(recoverRecentPropertyNotifications/);
 assert.match(source,/isTimelyPropertyDetection\(call, now\)/);
 const delivery=readFileSync("base44/functions/notifyPropertyAlertSms/entry.ts","utf8");
 assert.ok(delivery.indexOf("receipt = latestReceipt") < delivery.indexOf("provider = await sendCompanyEmail"));
 assert.match(delivery,/success: results.failed === 0 && results.unknown === 0/);
});
