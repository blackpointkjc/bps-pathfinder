import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Method not allowed' }, { status: 405 });
    }

    const base44 = createClientFromRequest(req);
    const signature = req.headers.get('stripe-signature');
    const body = await req.text();
    const stripeSecretKey = Deno.env.get('STRIPE_WEBHOOK_SECRET');
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');

    if (!signature || !stripeSecretKey) {
      return Response.json({ error: 'Invalid signature or secret' }, { status: 400 });
    }

    // Import Stripe
    const { default: Stripe } = await import('npm:stripe@18.0.0');
    const stripe = new Stripe(stripeKey);

    // Verify and construct the event
    let event;
    try {
      event = await stripe.webhooks.constructEventAsync(body, signature, stripeSecretKey);
    } catch (err) {
      return Response.json({ error: 'Invalid signature' }, { status: 400 });
    }

    // Handle checkout.session.completed event
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const orderNumber = session.metadata?.order_number;

      if (!orderNumber) {
        return Response.json({ error: 'No order number in metadata' }, { status: 400 });
      }

      // Find enrollment by order number
      try {
        const enrollments = await base44.asServiceRole.entities.Enrollment.filter({ order_number: orderNumber });
        
        if (enrollments && enrollments.length > 0) {
          const enrollment = enrollments[0];

          // Update enrollment to mark as paid
          await base44.asServiceRole.entities.Enrollment.update(enrollment.id, {
            payment_status: 'completed',
            order_status: 'paid',
            payment_id: session.payment_intent
          });

          // Send management notification
          try {
            await base44.asServiceRole.functions.invoke('notifyPaidEnrollment', { enrollment });
          } catch (e) {
            console.error('Failed to send management notification:', e.message);
          }

          // Send confirmation email to customer
          try {
            const courseDetails = enrollment.course_details ? JSON.parse(enrollment.course_details) : [];
            await base44.asServiceRole.functions.invoke('sendEnrollmentConfirmation', {
              enrollmentId: enrollment.id,
              customerEmail: enrollment.email,
              firstName: enrollment.first_name,
              lastName: enrollment.last_name,
              orderNumber: enrollment.order_number,
              courses: courseDetails,
              totalAmount: enrollment.total_amount,
              attendanceType: enrollment.attendance_type,
              classDate: enrollment.class_date,
              classTime: enrollment.class_time,
              enrollment
            });
          } catch (e) {
            console.error('Failed to send confirmation email:', e.message);
          }
        }
      } catch (e) {
        console.error('Failed to process enrollment:', e.message);
        return Response.json({ error: 'Failed to process enrollment' }, { status: 500 });
      }
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error('Webhook error:', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});