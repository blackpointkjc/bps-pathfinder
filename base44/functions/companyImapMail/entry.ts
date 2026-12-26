const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { createClientFromRequest } from 'npm:@base44/sdk';
import { ImapFlow } from 'npm:imapflow@2';
import nodemailer from 'npm:nodemailer@6.9.16';
import { simpleParser } from 'npm:mailparser@3.7.2';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch{return false;}
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json' },
});

Deno.serve(async (req) => {
  let imap: ImapFlow | null = null;
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const caller = await base44.auth.me().then(__portalAppIdentity);
    if (!caller?.id) return json({ error: 'Authentication required.' }, 401);

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'status');
    const mailboxId = String(body?.mailbox_id || '');

    const records = mailboxId
      ? [await base44.asServiceRole.entities.CompanyImapMailbox.get(mailboxId).catch(() => null)].filter(Boolean)
      : await base44.asServiceRole.entities.CompanyImapMailbox.filter({ user_id: caller.id, active: true }, '-updated_date', 20).catch(() => []);

    if (action === 'status') {
      const isAdmin = caller.role === 'admin';
      return json({ mailboxes: (records || []).filter((row:any) => row.active !== false && row.approved_by_company !== false && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(row.mailbox_email || ''))).map((row: any) => ({
        id: row.id,
        user_id: row.user_id,
        mailbox_email: row.mailbox_email,
        display_name: row.display_name || row.mailbox_email,
        active: row.active !== false,
        approved_by_company: row.approved_by_company !== false,
        ...(isAdmin ? {
          imap_host: row.imap_host,
          imap_port: row.imap_port,
          smtp_host: row.smtp_host,
          smtp_port: row.smtp_port,
          username: row.username,
        } : {}),
        last_verified_at: row.last_verified_at || null,
        last_error: row.last_error || '',
      })) });
    }

    const mailbox: any = records?.[0];
    if (!mailbox) return json({ error: 'No company IMAP mailbox is assigned.' }, 404);
    const isAdmin = caller.role === 'admin';
    if (!isAdmin && String(mailbox.user_id) !== String(caller.id)) return json({ error: 'Mailbox access denied.' }, 403);
    if (mailbox.active === false || mailbox.approved_by_company === false) return json({ error: 'This company mailbox is not active.' }, 403);

    if (action === 'update_password') {
      const nextPassword = String(body?.password || '');
      if (!nextPassword || nextPassword.length < 4) return json({ error: 'Enter the new company email password.' }, 400);
      // Test the replacement credential before persisting it so a typo cannot
      // break the officer's working mailbox.
      const testClient = new ImapFlow({
        host: mailbox.imap_host,
        port: Number(mailbox.imap_port || 993),
        secure: mailbox.imap_secure !== false,
        auth: { user: mailbox.username, pass: nextPassword },
        logger: false,
      });
      try {
        await testClient.connect();
        await testClient.logout();
      } catch (error) {
        try { await testClient.logout(); } catch {}
        return json({ error: `The new password was not accepted by the company mail server: ${error?.message || 'authentication failed'}` }, 400);
      }
      await base44.asServiceRole.entities.CompanyImapMailbox.update(mailbox.id, {
        password: nextPassword,
        last_verified_at: new Date().toISOString(),
        last_error: '',
        updated_by: caller.email || caller.id,
      });
      return json({ ok: true, mailbox_email: mailbox.mailbox_email });
    }

    if (!mailbox.password) return json({ error: 'No IMAP password is configured. For Microsoft 365, standard username/password IMAP often requires OAuth2; use the supported Microsoft connection rather than a normal login password.' }, 400);

    const connectImap = async () => {
      imap = new ImapFlow({
        host: mailbox.imap_host,
        port: Number(mailbox.imap_port || 993),
        secure: mailbox.imap_secure !== false,
        auth: { user: mailbox.username, pass: mailbox.password },
        logger: false,
        connectionTimeout: 25000,
        greetingTimeout: 20000,
        socketTimeout: 30000,
      });
      imap.on('error', (error:any) => console.warn('companyImapMail IMAP client error', {
        code:String(error?.code || ''), message:String(error?.message || ''),
        serverResponseCode:String(error?.serverResponseCode || ''),
      }));
      try { await imap.connect(); } catch(error:any) {
        const message = String(error?.message || 'Connection failed');
        const hint = /auth|login|credential|authenticate|basic/i.test(message) && /office365|outlook\.office365|hotmail|outlook\.com/i.test(String(mailbox.imap_host || '')) ? ' Microsoft 365 may require OAuth2 rather than password authentication.' : '';
        const networkHint = /establish connection in required time|etimedout|timeout|econnrefused|enotfound|network unreachable/i.test(message)
          ? ' The IMAP server could not be reached reliably from the Pathfinder backend. This is a network/IMAP service connection problem, not evidence of an incorrect password. Confirm that outbound TLS traffic to the IMAP host on port 993 is permitted.' : '';
        const reason = String(imap?.byeReason || error?.responseText || error?.serverResponseCode || '');
        throw new Error(`IMAP connection failed: ${message}${reason ? ` (server: ${reason})` : ''}.${networkHint}${hint}`);
      }
      return imap;
    };

    if (action === 'send') {
      const transport = nodemailer.createTransport({
        host: String(mailbox.smtp_host || '').toLowerCase() === 'imap.purelymail.com' ? 'smtp.purelymail.com' : mailbox.smtp_host,
        port: Number(mailbox.smtp_port || 465),
        secure: mailbox.smtp_secure !== false,
        auth: { user: mailbox.username, pass: mailbox.password },
      });
      const info = await transport.sendMail({
        from: { name: mailbox.display_name || mailbox.mailbox_email, address: mailbox.mailbox_email },
        replyTo: mailbox.reply_to || mailbox.mailbox_email,
        to: body.to || [],
        cc: body.cc || [],
        bcc: body.bcc || [],
        subject: String(body.subject || ''),
        text: String(body.text || body.body || ''),
        html: body.html || undefined,
      });
      await base44.asServiceRole.entities.CompanyImapMailbox.update(mailbox.id, { last_verified_at: new Date().toISOString(), last_error: '' }).catch(() => null);
      return json({ ok: true, message_id: info.messageId || '' });
    }

    if (action === 'verify') {
      const report: Record<string, unknown> = {
        mailbox_email: mailbox.mailbox_email,
        imap: { ok: false, server: mailbox.imap_host, port: Number(mailbox.imap_port || 993) },
        inbox: { ok: false }, smtp: { ok: false, server: mailbox.smtp_host, port: Number(mailbox.smtp_port || 465) },
      };
      try {
        let client = await connectImap();
        report.imap = {ok:true,server:mailbox.imap_host,port:Number(mailbox.imap_port || 993)};
        // A successful IMAP greeting/login does not guarantee that the session
        // stays usable long enough to select INBOX. Retry a dropped session once.
        let inboxError: any = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (attempt > 0) {
              try { await client.logout(); } catch {}
              client = await connectImap();
            }
            const mailboxInfo = await client.mailboxOpen('INBOX', {readOnly:true});
            report.inbox = {ok:true,message_count:Number(mailboxInfo?.exists || 0),reconnected:attempt > 0};
            inboxError = null;
            break;
          } catch (error:any) {
            inboxError = error;
            const message = String(error?.message || 'INBOX open failed');
            if (attempt === 1 || !/connection not available|not connected|connection closed|socket|econnreset|timeout/i.test(message)) break;
          }
        }
        if (inboxError) report.inbox = {ok:false,error:String(inboxError?.message || 'INBOX unavailable after reconnect'),connection_usable:client.usable === true};
      } catch(error:any) {
        const message=String(error?.message || 'IMAP connection or inbox access failed');
        if (!(report.imap as any).ok) report.imap = {ok:false,error:message,server:mailbox.imap_host,port:Number(mailbox.imap_port || 993)};
        report.inbox = {ok:false,error:(report.imap as any).ok ? message : 'Cannot open inbox until IMAP login succeeds'};
      }
      try {
        const transport = nodemailer.createTransport({
          host: String(mailbox.smtp_host || '').toLowerCase() === 'imap.purelymail.com' ? 'smtp.purelymail.com' : mailbox.smtp_host,
          port: Number(mailbox.smtp_port || 465), secure: mailbox.smtp_secure !== false,
          auth: {user:mailbox.username,pass:mailbox.password},
          connectionTimeout:12000, greetingTimeout:12000, socketTimeout:20000,
        });
        await transport.verify();
        report.smtp = {ok:true,server:mailbox.smtp_host,port:Number(mailbox.smtp_port || 465)};
        transport.close();
      } catch(error:any) { report.smtp = {ok:false,error:String(error?.message || 'SMTP authentication failed'),server:mailbox.smtp_host}; }
      // TLS connectivity is already exercised by the authenticated IMAP client.
      // Do not use Deno.connectTls in this runtime: unsupported native sockets
      // produced misleading fd errors unrelated to the remote mail service.
      if (!(report.inbox as any).ok) report.network = {
        ok:null,
        detail:'IMAP connection diagnostics are shown above. An independent socket probe is not supported by this host.',
      };
      const ok = (report.imap as any).ok && (report.inbox as any).ok && (report.smtp as any).ok;
      await base44.asServiceRole.entities.CompanyImapMailbox.update(mailbox.id, {
        ...(ok ? {last_verified_at:new Date().toISOString()} : {}),
        last_error:ok ? '' : [(report.imap as any).error,(report.inbox as any).error,(report.smtp as any).error].filter(Boolean).join(' | '),
      }).catch(()=>null);
      return json({ok, ...report});
    }

    const client = await connectImap();

    if (action === 'folders') {
      const folders = await client.list();
      return json({ folders: folders.map((folder: any) => ({
        id: folder.path,
        displayName: folder.name || folder.path,
        path: folder.path,
        specialUse: folder.specialUse || '',
      })) });
    }

    const folder = String(body.folder || 'INBOX');
    const lock = await client.getMailboxLock(folder);
    try {
      if (action === 'messages') {
        const count = Number(client.mailbox?.exists || 0);
        if (!count) return json({ messages: [] });
        const limit = Math.min(50, Math.max(10, Number(body.limit || 30)));
        const start = Math.max(1, count - limit + 1);
        const rows: any[] = [];
        for await (const msg of client.fetch(`${start}:*`, { uid: true, envelope: true, flags: true, internalDate: true, source: true })) {
          const parsed = await simpleParser(msg.source);
          rows.push({
            id: String(msg.uid),
            uid: msg.uid,
            subject: parsed.subject || msg.envelope?.subject || '(No subject)',
            from: { emailAddress: { name: parsed.from?.value?.[0]?.name || '', address: parsed.from?.value?.[0]?.address || '' } },
            toRecipients: (parsed.to?.value || []).map((x: any) => ({ emailAddress: { name: x.name || '', address: x.address || '' } })),
            receivedDateTime: (parsed.date || msg.internalDate || new Date()).toISOString(),
            bodyPreview: String(parsed.text || '').slice(0, 300),
            body: { contentType: parsed.html ? 'html' : 'text', content: parsed.html || parsed.text || '' },
            isRead: msg.flags?.has('\\Seen') || false,
            hasAttachments: (parsed.attachments || []).length > 0,
            _imap: true,
          });
        }
        rows.sort((a, b) => new Date(b.receivedDateTime).getTime() - new Date(a.receivedDateTime).getTime());
        const unseen = await client.search({ seen: false }).catch(() => []);
        return json({ messages: rows, unreadCount: Array.isArray(unseen) ? unseen.length : 0 });
      }

      const uid = Number(body.uid || body.message_id || 0);
      if (!uid) return json({ error: 'Message UID is required.' }, 400);

      if (action === 'message') {
        const msg: any = await client.fetchOne(uid, { uid: true, envelope: true, flags: true, internalDate: true, source: true }, { uid: true });
        if (!msg) return json({ error: 'Message not found.' }, 404);
        const parsed = await simpleParser(msg.source);
        return json({ message: {
          id: String(msg.uid), uid: msg.uid, subject: parsed.subject || '(No subject)',
          from: { emailAddress: { name: parsed.from?.value?.[0]?.name || '', address: parsed.from?.value?.[0]?.address || '' } },
          receivedDateTime: (parsed.date || msg.internalDate || new Date()).toISOString(),
          bodyPreview: String(parsed.text || '').slice(0, 300),
          body: { contentType: parsed.html ? 'html' : 'text', content: parsed.html || parsed.text || '' },
          isRead: msg.flags?.has('\\Seen') || false,
          hasAttachments: (parsed.attachments || []).length > 0,
          _imap: true,
        } });
      }

      if (action === 'mark_read') {
        if (body.read === false) await client.messageFlagsRemove(uid, ['\\Seen'], { uid: true });
        else await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
        return json({ ok: true });
      }

      if (action === 'delete') {
        await client.messageDelete(uid, { uid: true });
        return json({ ok: true });
      }

      return json({ error: 'Unsupported IMAP action.' }, 400);
    } finally {
      lock.release();
    }
  } catch (error) {
    console.error('companyImapMail error', error);
    return json({ error: error?.message || 'Company mail operation failed.' }, 500);
  } finally {
    try { if (imap) await imap.logout(); } catch {}
  }
});
