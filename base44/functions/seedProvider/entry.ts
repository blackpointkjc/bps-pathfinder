import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user || user.role !== 'admin') {
      return Response.json({ error: 'Admin access required' }, { status: 403 });
    }

    const provider = {
      dba_name: 'Black Point',
      business_name: 'KJC Security Solution',
      dcjs_id: '88-30474',
      fein: '',
      address: 'New Jersey',
      phone: '',
      email: '',
      director_name: ''
    };

    const existing = await base44.entities.DcjsProvider.list();
    
    let result;
    if (existing.length > 0) {
      result = await base44.entities.DcjsProvider.update(existing[0].id, provider);
    } else {
      result = await base44.entities.DcjsProvider.create(provider);
    }

    return Response.json({ 
      success: true,
      provider: result,
      message: 'Provider information saved'
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});