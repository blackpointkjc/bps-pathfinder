import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const {
      first_name,
      last_name,
      email,
      phone,
      date_of_birth,
      dcjs_number,
      company_name,
      cartItems,
      promoDiscount,
      payment_method
    } = await req.json();

    if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
      return Response.json({ error: 'Cart is empty' }, { status: 400 });
    }

    // Generate order number
    const timestamp = Date.now().toString().slice(-8);
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    const orderNumber = `BPS-${timestamp}-${random}`;

    // Calculate total
    const subtotal = cartItems.reduce((sum, item) => sum + item.price, 0);
    const afterPromo = Math.max(0, subtotal - (promoDiscount || 0));
    
    // Calculate 4% fee if paying online
    const onlineFee = payment_method === 'online' ? afterPromo * 0.04 : 0;
    
    const totalAmount = afterPromo + onlineFee;

    // Create enrollment record with per-course data
    const enrollmentData = {
      order_number: orderNumber,
      first_name,
      last_name,
      email,
      phone,
      date_of_birth,
      dcjs_number,
      company_name: company_name || '',
      course_ids: cartItems.map(c => c.id).join(','),
      course_details: JSON.stringify(cartItems),
      total_amount: totalAmount,
      subtotal_amount: afterPromo,
      payment_status: 'pending',
      order_status: 'pending_payment',
      attendance_type: 'mixed',
      payment_method: payment_method || 'online',
      confirmation_sent: false
    };
    
    const enrollment = await base44.entities.Enrollment.create(enrollmentData);

    return Response.json({
      success: true,
      orderNumber,
      enrollmentId: enrollment.id,
      totalAmount
    });
  } catch (error) {
    console.error('Create enrollment error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});