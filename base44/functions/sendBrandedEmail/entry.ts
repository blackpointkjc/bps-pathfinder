// Generic unsolicited mail endpoint retired. Use a purpose-built verified workflow.
export default async function(req:Request):Promise<Response>{return Response.json({error:'Generic mailbox sending is disabled.'},{status:410,headers:{'Cache-Control':'no-store'}});}
