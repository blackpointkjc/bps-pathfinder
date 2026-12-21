import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';
import Stripe from 'npm:stripe@14.8.0';

// Legacy function name kept for callers; checkout goes through existing Stripe
// SDK directly. No WixPayments integration or LLM call is made.
Deno.serve(async (req)=>{
  try {
    const base44=createClientFromRequest(req);
    const user=await base44.auth.me();
    if(!user)return Response.json({error:'Sign in required'},{status:401});
    const body=await req.json();
    const result=await base44.asServiceRole.functions.invoke('createStripeCheckout',{
      cartItems:body.cartItems,customerData:body.customerData,promoDiscount:body.promoDiscount
    });
    const data=result?.data||result;
    if(data?.error)return Response.json({error:data.error},{status:400});
    if(!data?.sessionId)throw new Error('Checkout session was not created.');
    const stripe=new Stripe(Deno.env.get('STRIPE_SECRET_KEY'));
    const session=await stripe.checkout.sessions.retrieve(data.sessionId);
    if(!session.url)throw new Error('Stripe did not return a checkout URL.');
    return Response.json({checkoutUrl:session.url,cartTotal:session.amount_total/100,orderNumber:data.orderNumber});
  }catch(error:any){return Response.json({error:String(error?.message||error)},{status:500});}
});