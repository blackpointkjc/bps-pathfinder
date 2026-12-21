import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { first_name, last_name, email, phone, date_of_birth, dcjs_number, company_name, course_ids, total_amount, attendance_type, selected_schedule_id } = await req.json();

    if (!first_name || !last_name || !email || !phone || !date_of_birth || !dcjs_number || !course_ids || !total_amount || !attendance_type) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const timestamp = Date.now().toString().slice(-8);
    const random = Math.random().toString(36).substring(2, 7).toUpperCase();
    const orderNumber = `ORD-${timestamp}-${random}`;

    let classDate = '';
    let classTime = '';
    
    if (selected_schedule_id && attendance_type === 'in_person') {
      try {
        const schedule = await base44.entities.TrainingSchedule.get(selected_schedule_id);
        classDate = schedule.class_date;
        classTime = schedule.start_time;
      } catch (e) {
        console.error('Failed to fetch schedule:', e.message);
      }
    }

    const enrollment = await base44.entities.Enrollment.create({
      order_number: orderNumber,
      first_name,
      last_name,
      email,
      phone,
      date_of_birth,
      dcjs_number,
      company_name: company_name || '',
      course_ids: Array.isArray(course_ids) ? course_ids.join(',') : course_ids,
      total_amount: parseFloat(total_amount),
      attendance_type,
      selected_schedule_id: selected_schedule_id || '',
      class_date: classDate,
      class_time: classTime,
      payment_status: 'pending',
      order_status: 'pending_payment'
    });

    // Send admin notification
    const fullName = `${first_name} ${last_name}`;
    const courseList = Array.isArray(course_ids) ? course_ids.length : course_ids.split(',').length;
    const attendanceLabel = attendance_type === 'online' ? 'Online' : 'In-Person';

    const adminEmailBody = `
NEW ENROLLMENT RECEIVED

ORDER INFORMATION:
Order Number: ${orderNumber}
Date: ${new Date().toLocaleString()}

CUSTOMER DETAILS:
Name: ${fullName}
Email: ${email}
Phone: ${phone}
Date of Birth: ${date_of_birth}
DCJS Number: ${dcjs_number}
Company: ${company_name || 'N/A'}

ENROLLMENT:
Number of Courses: ${courseList}
Attendance Type: ${attendanceLabel}
Total Amount: $${total_amount}
Scheduled Date: ${classDate || 'To be confirmed'}
Scheduled Time: ${classTime || 'N/A'}

ACTION REQUIRED:
Contact the customer within 24-48 hours to confirm enrollment and provide training details.

---
This is an automated notification from Black Point Security Training System.
    `.trim();

    await sendGraph(base44,{
      to: 'management@blackpointkjc.com',
      subject: `New Enrollment: ${fullName} - Order #${orderNumber}`,
      body: adminEmailBody,
      from_name: 'Black Point Training System'
    });

    // Send invoice email to customer
    try {
      await base44.asServiceRole.functions.invoke('sendInvoiceEmail', { enrollment });
    } catch (e) {
      console.error('Failed to send invoice email:', e.message);
    }

    return Response.json({ 
      success: true,
      enrollment,
      orderNumber 
    });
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