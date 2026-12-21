import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { enrollment, orderNumber } = await req.json();

    if (!enrollment) {
      return Response.json({ error: 'Missing enrollment data' }, { status: 400 });
    }

    const { accessToken } = await base44.asServiceRole.connectors.getConnection('outlook');

    const courseDetails = enrollment.course_details ? JSON.parse(enrollment.course_details) : [];
    const courseList = courseDetails.map(c => `${c.course_code} - ${c.course_title} ($${c.price})`).join('\n');

    const emailBody = `
Dear ${enrollment.first_name} ${enrollment.last_name},

Thank you for your enrollment with Black Point Security Training!

Your enrollment has been confirmed. Here are your details:

ORDER DETAILS
─────────────────────────────
Order Number: ${orderNumber || enrollment.order_number}
Date: ${new Date().toLocaleDateString()}

ENROLLMENT INFORMATION
─────────────────────────────
Name: ${enrollment.first_name} ${enrollment.last_name}
Email: ${enrollment.email}
Phone: ${enrollment.phone}
DCJS Number: ${enrollment.dcjs_number}
Company: ${enrollment.company_name || 'N/A'}

COURSES ENROLLED
─────────────────────────────
${courseList}

TOTAL AMOUNT: $${enrollment.total_amount}

ATTENDANCE
─────────────────────────────
Type: ${enrollment.attendance_type === 'in_person' ? 'In-Person' : 'Online'}
${enrollment.class_date ? `Date: ${enrollment.class_date}` : ''}
${enrollment.class_time ? `Time: ${enrollment.class_time}` : ''}

NEXT STEPS
─────────────────────────────
1. Complete your payment to finalize your enrollment
2. You will receive a confirmation email once payment is processed
3. Our team will reach out within 24-48 hours with training details

If you have any questions, please contact us.

Best regards,
Black Point Security Training Team
`;

    const response = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          subject: `Enrollment Confirmation - Order #${orderNumber || enrollment.order_number}`,
          body: {
            contentType: 'text/plain',
            content: emailBody
          },
          toRecipients: [
            {
              emailAddress: {
                address: enrollment.email
              }
            }
          ]
        }
      })
    });

    if (!response.ok) {
      console.error('Outlook API error:', await response.text());
      return Response.json({ error: 'Failed to send email' }, { status: 500 });
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error('Email error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});