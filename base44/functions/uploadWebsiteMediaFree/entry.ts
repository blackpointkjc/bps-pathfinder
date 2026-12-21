import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

// No Base44 Core integrations. External public hosting is used only for files
// explicitly selected by an administrator for PUBLIC website publication.
const IMAGE_TYPES=/\.(jpe?g|png|webp|gif)$/i;
const VIDEO_TYPES=/\.(mp4|mov|webm|m4v|avi)$/i;
const IMAGE_MAX=990000; // img402's free permanent tier is for <=1 MB.
const VIDEO_MAX=60*1024*1024;
const cleanName=(s:string)=>s.replace(/[^a-z0-9._-]/gi,'_').slice(-115);
const uploadImage=async(file:File)=>{
  const form=new FormData();
  form.append('image',new File([file],cleanName(file.name),{type:file.type||'image/webp'}));
  const result=await fetch('https://img402.dev/api/free',{
    method:'POST',body:form,signal:AbortSignal.timeout(55000)
  });
  const payload=await result.json().catch(()=>({}));
  if(!result.ok)throw new Error('Image host rejected the upload (HTTP '+result.status+'): '+String(payload?.error||payload?.message||'Please retry').slice(0,110));
  const url=payload?.url;
  if(typeof url!=='string'||!/^https:\/\/i\.img402\.dev\/[a-zA-Z0-9_-]+\.(png|webp|jpe?g|gif)$/.test(url))throw new Error('Image hosting service did not return a usable image link.');
  if(payload.expiresAt!==null)throw new Error('Image host did not confirm permanent storage; photo was not added to the website.');
  return {url,provider:'img402',kind:'image'};
};
const uploadVideo=async(file:File)=>{
  const form=new FormData();
  form.append('file',new File([file],cleanName(file.name),{type:file.type||'video/mp4'}));
  const result=await fetch('https://anonmp4api.xyz/upload',{
    method:'POST',body:form,signal:AbortSignal.timeout(100000)
  });
  const payload=await result.json().catch(()=>({}));
  if(!result.ok||payload?.success!==true)throw new Error('Video host rejected the upload (HTTP '+result.status+'): '+String(payload?.error||payload?.message||'Please retry').slice(0,110));
  const videoId=String(payload.video_id||'');
  if(!/^[a-zA-Z0-9]{8,40}$/.test(videoId))throw new Error('Video host did not return a valid video reference.');
  // Use a fixed, trusted embed location, never an arbitrary upstream URL.
  return {url:'https://anonmp4.art/embed/'+videoId,provider:'anonmp4',kind:'video'};
};
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return Response.json({error:'POST required'},{status:405});
  try {
    const sdk=createClientFromRequest(req);
    const user=await sdk.auth.me().catch(()=>null);
    if(user?.role!=='admin')return Response.json({error:'Administrator login required'},{status:403});
    const form=await req.formData();
    const file=form.get('file');
    if(!(file instanceof File)||file.size<1)return Response.json({error:'Choose a valid photo or video.'},{status:400});
    const isImage=IMAGE_TYPES.test(file.name),isVideo=VIDEO_TYPES.test(file.name);
    if(!isImage&&!isVideo)return Response.json({error:'Supported: JPG, PNG, WebP, GIF, MP4, MOV, WebM, M4V or AVI. Convert HEIC photos to JPEG/WebP before uploading.'},{status:400});
    if(isImage&&file.size>IMAGE_MAX)return Response.json({error:'Photo must be under 1 MB. The website normally compresses photos automatically.'},{status:413});
    if(isVideo&&file.size>VIDEO_MAX)return Response.json({error:'Video must be 60 MB or smaller.'},{status:413});
    const saved=isVideo?await uploadVideo(file):await uploadImage(file);
    return Response.json({success:true,file_url:saved.url,provider:saved.provider,kind:saved.kind,size:file.size});
  }catch(error:any){
    const message=String(error?.message||error).slice(0,250);
    console.error('Website public media upload failure:',message);
    return Response.json({error:'Unable to upload media. '+message},{status:502});
  }
});