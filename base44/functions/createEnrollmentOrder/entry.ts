// Retired integration: no active UI or workflow references this legacy API.
// A replacement must have configured credentials, a trusted catalog and verified
// provider payment events (or allowlisted storage for media). Fail closed.
export default async function(req:Request):Promise<Response>{
 return Response.json({error:'This legacy integration is disabled.',code:'LEGACY_INTEGRATION_DISABLED'},{status:410,headers:{'Cache-Control':'no-store'}});
}
