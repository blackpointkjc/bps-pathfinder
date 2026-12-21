import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { enrollment } = await req.json();

    if (!enrollment) {
      return Response.json({ error: 'Missing enrollment data' }, { status: 400 });
    }

    const courseDetails = enrollment.course_details ? JSON.parse(enrollment.course_details) : [];
    const courseListHTML = courseDetails.map(c => `
      <tr>
        <td style="padding: 10px; border: 1px solid #ddd;">${c.course_code || ''}: ${c.course_title || 'Course'}</td>
        <td style="padding: 10px; border: 1px solid #ddd; text-align: right;">$${c.price || '0'}</td>
      </tr>
    `).join('');

    const attendanceLabel = enrollment.attendance_type === 'online' ? 'Online' : 'In-Person';

    const emailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
        <h2>Enrolled Student - Payment Received</h2>
        
        <hr style="border: 1px solid #ddd; margin: 20px 0;">
        
        <h3>Student Information</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Name</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.first_name} ${enrollment.last_name}</td>
          </tr>
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Email</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.email}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Phone</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.phone}</td>
          </tr>
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Date of Birth</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.date_of_birth}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>DCJS Number</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.dcjs_number}</td>
          </tr>
          ${enrollment.company_name ? `
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Company</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.company_name}</td>
          </tr>
          ` : ''}
        </table>
        
        <h3 style="margin-top: 20px;">Order Information</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Order Number</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.order_number || 'N/A'}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Payment Status</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd; color: #28a745;"><strong>PAID</strong></td>
          </tr>
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Total Amount</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">$${enrollment.total_amount}</td>
          </tr>
        </table>
        
        <h3 style="margin-top: 20px;">Courses Enrolled</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background-color: #f5f5f5;">
              <th style="padding: 10px; border: 1px solid #ddd; text-align: left;">Course</th>
              <th style="padding: 10px; border: 1px solid #ddd; text-align: right;">Price</th>
            </tr>
          </thead>
          <tbody>
            ${courseListHTML}
          </tbody>
        </table>
        
        <h3 style="margin-top: 20px;">Class Details</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Attendance Type</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${attendanceLabel}</td>
          </tr>
          ${enrollment.class_date ? `
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Scheduled Date</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${enrollment.class_date}${enrollment.class_time ? ` at ${enrollment.class_time}` : ''}</td>
          </tr>
          ` : ''}
        </table>
        
        <hr style="border: 1px solid #ddd; margin: 20px 0;">
        
        <p style="color: #666; font-size: 12px;">
          Payment received and processed successfully. Student confirmation email has been sent.
        </p>
      </div>
    `;

    // Send to management with copy to Joseph
    await sendGraph(base44,{
      to: 'management@blackpointkjc.com',
      subject: 'Enrolled student',
      body: emailBody,
      from_name: 'Black Point Training System'
    });

    // Also send to Joseph
    await sendGraph(base44,{
      to: 'jsherrill@blackpointkjc.com',
      subject: 'Enrolled student',
      body: emailBody,
      from_name: 'Black Point Training System'
    });

    console.log('Management notifications sent to management@blackpointkjc.com and jsherrill@blackpointkjc.com');

    return Response.json({ success: true, message: 'Management notification sent' });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
// Use the company's connected Outlook account via Microsoft Graph directly,
// not Base44's credit-metered Core.SendEmail integration.
async function sendGraph(base44:any, details:{to:string,subject:string,body:string,from_name?:string}) {
  const {accessToken}=await base44.asServiceRole.connectors.getConnection('outlook');
  if(!accessToken)throw new Error('Company Outlook mail connection requires renewal.');
  const to=String(details.to||'').trim();
  if(!/^\S+@\S+\.\S+$/.test(to))throw new Error('Invalid recipient address.');
  const html=/<[a-z][\s\S]*>/i.test(details.body||'');
  const response=await fetch('https://graph.microsoft.com/v1.0/me/sendMail',{
    method:'POST',
    headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},
    body:JSON.stringify({message:{
      subject:String(details.subject||'BlackPoint notice').slice(0,240),
      body:{contentType:html?'HTML':'Text',content:String(details.body||'')},
      toRecipients:[{emailAddress:{address:to}}]
    },saveToSentItems:true})
  });
  if(!response.ok)throw new Error(`Microsoft Graph rejected email (HTTP ${response.status}): ${(await response.text()).slice(0,240)}`);
}