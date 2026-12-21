import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { enrollmentId, customerEmail, firstName, lastName, orderNumber, courses, totalAmount, attendanceType, classDate, classTime, enrollment } = await req.json();

    if (!customerEmail || !firstName || !lastName) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const fullName = `${firstName} ${lastName}`;
    const attendanceLabel = attendanceType === 'online' ? 'Online' : 'In-Person';
    const classInfo = classDate ? `${classDate}${classTime ? ` at ${classTime}` : ''}` : 'To be confirmed';

    const courseDetails = courses || (enrollment?.course_details ? JSON.parse(enrollment.course_details) : []);
    const courseListHTML = courseDetails.map(c => `
      <tr>
        <td style="padding: 10px; border: 1px solid #ddd;">${c.course_code || ''}: ${c.course_title || 'Course'}</td>
        <td style="padding: 10px; border: 1px solid #ddd; text-align: right;">$${c.price || '0'}</td>
      </tr>
    `).join('');

    const emailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
        <h2>Enrollment Confirmation</h2>
        <p>Dear ${firstName},</p>
        <p>Thank you for your enrollment with Black Point Security Training. Your confirmation details are below:</p>
        
        <hr style="border: 1px solid #ddd; margin: 20px 0;">
        
        <h3>Order Information</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <tr style="background-color: #f5f5f5;">
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Order Number</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${orderNumber || 'N/A'}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border: 1px solid #ddd;"><strong>Date</strong></td>
            <td style="padding: 10px; border: 1px solid #ddd;">${new Date().toLocaleDateString()}</td>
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
        
        <h3 style="margin-top: 20px; text-align: right;">Total: $${totalAmount || '0'}</h3>
        
        ${classDate ? `
          <h3 style="margin-top: 20px;">Scheduled Class</h3>
          <p><strong>${classDate}${classTime ? ` at ${classTime}` : ''}</strong></p>
        ` : ''}
        
        <h3 style="margin-top: 20px;">Attendance Type</h3>
        <p>${attendanceLabel}</p>
        
        <hr style="border: 1px solid #ddd; margin: 20px 0;">
        
        <h3>Next Steps</h3>
        <p>Please allow 24–48 hours for access to any online training classes purchased. Be sure to check your email, including your spam folder, for access to the training platform.</p>
        <p>Our training coordinator will contact you within 24-48 hours to confirm all details and answer any questions you may have.</p>
        
        <hr style="border: 1px solid #ddd; margin: 20px 0;">
        
        <p style="color: #666; font-size: 12px;">
          <strong>Enrollment Details:</strong><br>
          Name: ${fullName}<br>
          Email: ${customerEmail}<br>
          ${enrollment?.phone ? `Phone: ${enrollment.phone}<br>` : ''}
          ${enrollment?.dcjs_number ? `DCJS Number: ${enrollment.dcjs_number}` : ''}
        </p>
        
        <p style="color: #666; font-size: 12px; margin-top: 20px;">
          Questions? Contact Black Point Security Training<br>
          We're here to help!
        </p>
      </div>
    `;

    await sendGraph(base44,{
      to: customerEmail,
      subject: `Enrollment Confirmation - Order #${orderNumber}`,
      body: emailBody,
      from_name: 'Black Point Training'
    });

    console.log(`Sent confirmation email to ${customerEmail}`);

    if (enrollmentId) {
      try {
        await base44.entities.Enrollment.update(enrollmentId, { confirmation_sent: true });
      } catch (e) {
        console.error('Failed to update enrollment confirmation status:', e.message);
      }
    }

    return Response.json({ success: true, message: 'Confirmation email sent' });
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