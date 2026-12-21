// Disabled legacy function stub retained for Base44 deployment compatibility.
// The temporary test workflow has been archived and this endpoint cannot email.
Deno.serve(() => Response.json({error:'Temporary mail verification endpoint is disabled.'},{status:410}));