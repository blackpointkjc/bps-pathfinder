import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

// Generates a short-lived Cloudinary signature. Browser uploads directly to
// company-managed Cloudinary storage; Base44 Core.UploadFile is never called.
// Requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
Deno.serve(async (req) => {
  if(req.method!=='POST')return Response.json({error:'POST required'},{status:405});
  const base44=createClientFromRequest(req);
  const user=await base44.auth.me().catch(()=>null);
  if(user?.role!=='admin')return Response.json({error:'Administrator access required'},{status:403});
  const cloudName=Deno.env.get('CLOUDINARY_CLOUD_NAME');
  const apiKey=Deno.env.get('CLOUDINARY_API_KEY');
  const secret=Deno.env.get('CLOUDINARY_API_SECRET');
  if(!cloudName||!apiKey||!secret)return Response.json({
    error:'Company media storage is not configured. An administrator must configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in Base44 backend secrets. No Base44 integration credits will be used.'
  },{status:503});
  const { kind }=await req.json().catch(()=>({}));
  if(!['image','video'].includes(kind))return Response.json({error:'Unsupported media type'},{status:400});
  const timestamp=Math.floor(Date.now()/1000);
  const folder='blackpoint-website';
  const parameters=`folder=${folder}&timestamp=${timestamp}${secret}`;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-1',new TextEncoder().encode(parameters)));
  const signature=Array.from(digest).map(v=>v.toString(16).padStart(2,'0')).join('');
  return Response.json({cloud_name:cloudName,api_key:apiKey,signature,timestamp,folder,resource_type:kind});
});