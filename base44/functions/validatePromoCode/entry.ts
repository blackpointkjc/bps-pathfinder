import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { code, total } = body;

    if (!code || !total) {
      return Response.json({ error: 'Code and total are required' }, { status: 400 });
    }

    // Find promo code
    const promos = await base44.asServiceRole.entities.Promo.filter({ 
      code: code.toUpperCase(),
      active: true
    });

    if (promos.length === 0) {
      return Response.json({ valid: false, message: 'Promo code not found' }, { status: 200 });
    }

    const promo = promos[0];
    const now = new Date().toISOString().split('T')[0];

    // Check date validity
    if (promo.start_date && now < promo.start_date) {
      return Response.json({ valid: false, message: 'Promo code not yet active' }, { status: 200 });
    }
    if (promo.end_date && now > promo.end_date) {
      return Response.json({ valid: false, message: 'Promo code has expired' }, { status: 200 });
    }

    // Check usage limits
    if (promo.max_uses && promo.times_used >= promo.max_uses) {
      return Response.json({ valid: false, message: 'Promo code usage limit reached' }, { status: 200 });
    }

    // Calculate discount
    let discountAmount = 0;
    if (promo.discount_type === 'percentage') {
      discountAmount = total * (promo.discount_value / 100);
    } else {
      discountAmount = promo.discount_value;
    }

    const finalTotal = Math.max(0, total - discountAmount);

    return Response.json({
      valid: true,
      promo_id: promo.id,
      discount_amount: discountAmount,
      final_total: finalTotal,
      discount_type: promo.discount_type,
      discount_value: promo.discount_value
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});