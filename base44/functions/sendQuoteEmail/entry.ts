import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  const user = await base44.auth.me();
  if (user?.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { recipient_name, recipient_email, service_type, quote_details, pricing, valid_until, inquiry_id } = await req.json();

  if (!recipient_email || !recipient_name) {
    return Response.json({ error: 'Recipient name and email are required' }, { status: 400 });
  }

  const { accessToken } = await base44.asServiceRole.connectors.getConnection('outlook');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 650px; margin: 0 auto; background: #fff;">
      <div style="background: #000; padding: 24px 32px; text-align: center;">
        <h1 style="color: #f59e0b; margin: 0; font-size: 22px; letter-spacing: 2px;">BLACK POINT</h1>
        <p style="color: #9ca3af; margin: 4px 0 0; font-size: 12px; letter-spacing: 4px; text-transform: uppercase;">KJC Security Solution</p>
      </div>

      <div style="padding: 32px;">
        <h2 style="color: #111; font-size: 20px; margin-bottom: 4px;">Security Services Quote</h2>
        <p style="color: #6b7280; margin-bottom: 24px; font-size: 14px;">Prepared exclusively for ${recipient_name}</p>

        <table style="width:100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr style="background: #f9fafb;">
            <td style="padding: 10px 14px; font-weight: 600; color: #374151; font-size: 14px; border: 1px solid #e5e7eb;">Service Type</td>
            <td style="padding: 10px 14px; color: #111; font-size: 14px; border: 1px solid #e5e7eb;">${service_type}</td>
          </tr>
          ${valid_until ? `<tr>
            <td style="padding: 10px 14px; font-weight: 600; color: #374151; font-size: 14px; border: 1px solid #e5e7eb;">Valid Until</td>
            <td style="padding: 10px 14px; color: #111; font-size: 14px; border: 1px solid #e5e7eb;">${valid_until}</td>
          </tr>` : ''}
        </table>

        ${quote_details ? `
        <div style="background: #f9fafb; border-left: 4px solid #f59e0b; padding: 16px 20px; margin-bottom: 24px;">
          <h3 style="margin: 0 0 8px; font-size: 15px; color: #111;">Scope of Services</h3>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.6; white-space: pre-line;">${quote_details}</p>
        </div>` : ''}

        ${pricing ? `
        <div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 4px; padding: 16px 20px; margin-bottom: 24px;">
          <h3 style="margin: 0 0 8px; font-size: 15px; color: #92400e;">Pricing</h3>
          <p style="margin: 0; color: #374151; font-size: 14px; line-height: 1.6; white-space: pre-line;">${pricing}</p>
        </div>` : ''}

        <p style="color: #6b7280; font-size: 13px; line-height: 1.6;">
          To accept this quote or ask questions, simply reply to this email or call us directly. We look forward to serving you.
        </p>
      </div>

      <div style="background: #111; padding: 20px 32px; text-align: center;">
        <p style="color: #9ca3af; font-size: 12px; margin: 0;">KJC Security Solution (DBA Black Point) &bull; Richmond, Virginia</p>
        <p style="color: #6b7280; font-size: 11px; margin: 6px 0 0;">This quote is confidential and intended solely for ${recipient_name}.</p>
      </div>
    </div>
  `;

  const sendResponse = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: {

        subject: `Security Services Quote — ${service_type} | Black Point`,
        body: { contentType: 'HTML', content: htmlBody },
        toRecipients: [{ emailAddress: { address: recipient_email, name: recipient_name } }],
        ccRecipients: [{ emailAddress: { address: 'management@blackpointkjc.com', name: 'Black Point Management' } }]
      },
      saveToSentItems: true
    })
  });

  if (!sendResponse.ok) {
    const err = await sendResponse.text();
    return Response.json({ error: `Failed to send: ${err}` }, { status: 500 });
  }

  // Save quote record
  await base44.asServiceRole.entities.Quote.create({
    inquiry_id: inquiry_id || '',
    recipient_name,
    recipient_email,
    service_type,
    quote_details: quote_details || '',
    pricing: pricing || '',
    valid_until: valid_until || '',
    status: 'sent'
  });

  return Response.json({ success: true });
});