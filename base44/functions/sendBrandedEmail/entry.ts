// Generic unsolicited mail endpoint retired. Use a purpose-built verified workflow.
Deno.serve(async(req:Request)=>Response.json({error:'Generic mailbox sending is disabled.',code:'LEGACY_INTEGRATION_DISABLED'},{status:410,headers:{'Cache-Control':'no-store'}}));
