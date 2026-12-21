import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { enrollment, orderNumber, paymentId } = await req.json();

    if (!enrollment) {
      return Response.json({ error: 'Missing enrollment data' }, { status: 400 });
    }

    const { accessToken } = await base44.asServiceRole.connectors.getConnection('outlook');

    const courseDetails = enrollment.course_details ? JSON.parse(enrollment.course_details) : [];
    const courseList = courseDetails.map(c => `${c.course_code} - ${c.course_title} ($${c.price})`).join('\n');

    const emailBody = `
Dear ${enrollment.first_name} ${enrollment.last_name},

Your payment has been received and confirmed!

PAYMENT CONFIRMATION
─────────────────────────────
Order Number: ${orderNumber || enrollment.order_number}
Payment ID: ${paymentId}
Amount Paid: $${enrollment.total_amount}
Date: ${new Date().toLocaleDateString()}
Status: PAID ✓

ENROLLMENT DETAILS
─────────────────────────────
Name: ${enrollment.first_name} ${enrollment.last_name}
Email: ${enrollment.email}
DCJS Number: ${enrollment.dcjs_number}
Company: ${enrollment.company_name || 'N/A'}

COURSES
─────────────────────────────
${courseList}

WHAT HAPPENS NEXT
─────────────────────────────
Our training team will contact you within 24-48 hours to:
• Confirm your enrollment
• Provide training location and schedule details
• Send any additional materials or documentation needed
• Answer any questions you may have

Please check your email, including your spam folder, for communication from our team.

Thank you for choosing Black Point Security Training!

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
          subject: `Payment Confirmed - Order #${orderNumber || enrollment.order_number}`,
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