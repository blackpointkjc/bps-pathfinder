Deno.serve(async (req) => {
  try {
    const stripeKey = (Deno.env.get('VITE_STRIPE_PUBLISHABLE_KEY') || '').trim();
    console.log('Stripe key from env:', stripeKey.substring(0, 20));
    
    if (!stripeKey) {
      return Response.json({ error: 'Stripe key not configured' }, { status: 500 });
    }

    return Response.json({ stripeKey });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});