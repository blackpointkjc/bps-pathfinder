import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { metadata, id: paymentId, amount_received } = await req.json();

    if (!metadata || !metadata.order_number) {
      return Response.json({ error: 'Missing order number in metadata' }, { status: 400 });
    }

    // Find enrollment by order number
    const enrollments = await base44.asServiceRole.entities.Enrollment.filter({
      order_number: metadata.order_number
    });

    if (!enrollments || enrollments.length === 0) {
      return Response.json({ error: 'Enrollment not found' }, { status: 404 });
    }

    const enrollment = enrollments[0];

    // Update enrollment with payment confirmation
    await base44.asServiceRole.entities.Enrollment.update(enrollment.id, {
      payment_status: 'completed',
      order_status: 'paid',
      payment_id: paymentId,
      confirmation_sent: true
    });

    // Send payment confirmation email via Outlook
    await base44.asServiceRole.functions.invoke('sendPaymentConfirmationEmailOutlook', {
      enrollment,
      orderNumber: metadata.order_number,
      paymentId
    });

    return Response.json({ success: true });
  } catch (error) {
    console.error('Payment success handler error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});