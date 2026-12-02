import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseAdmin,toCamelCase} from '@/lib/server/supabase';
import {requireRole} from '@/lib/server/auth';
import {enforceRateLimit} from '@/lib/server/rate-limit';
const MAX_IMAGE_SIZE=10*1024*1024;
const MAX_VIDEO_SIZE=90*1024*1024;
const ALLOWED_TYPES:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
function detectImageFormat(bytes:Uint8Array):string|null{
 if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'jpg';
 if(bytes.length>=8&&[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i)=>bytes[i]===v))return 'png';
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'webp';
 if(bytes.length>=6&&['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.slice(0,6))))return 'gif';
 return null;
}
function detectVideoFormat(bytes:Uint8Array):string|null{
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(4,8))==='ftyp')return 'mp4';
 if(bytes.length>=4&&bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return 'webm';
 return null;
}
export async function POST(request:NextRequest){
 try{await requireRole(['SUPER_ADMIN','SENIOR_EDITOR','EDITOR','REPORTER']);}catch(error){const forbidden=error instanceof Error&&error.message==='Forbidden';return NextResponse.json({error:forbidden?'You do not have permission to upload media':'Authentication required'},{status:forbidden?403:401});}
 const form=await request.formData();const file=form.get('file');const kind=form.get('kind');
 if(!(file instanceof File))return NextResponse.json({error:'No file provided'},{status:400});
 if(!file.size)return NextResponse.json({error:'The selected file is empty'},{status:400});
 const db=getSupabaseAdmin();
 if(kind==='article-video'){
  const videoLimit=await enforceRateLimit(request,'newsroom-video-upload',10,60*60);if(!videoLimit.allowed)return videoLimit.response!;
  if(file.size>MAX_VIDEO_SIZE)return NextResponse.json({error:'Videos must be 90MB or smaller.'},{status:400});
  const allowed:Record<string,string>={'video/mp4':'mp4','video/webm':'webm'};
  const format=allowed[file.type];if(!format)return NextResponse.json({error:'Only MP4 and WebM videos are supported.'},{status:400});
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(detectVideoFormat(bytes)!==format)return NextResponse.json({error:'The file content does not match a supported video format.'},{status:400});
  const path=`article-videos/${crypto.randomUUID()}.${format}`;
  const {error}=await db.storage.from('campus-radar-media').upload(path,file,{contentType:file.type,cacheControl:'31536000',upsert:false});
  if(error){console.error('Supabase video upload failed:',error.message);return NextResponse.json({error:'Video upload failed. Please try again.'},{status:502});}
  const {data}=db.storage.from('campus-radar-media').getPublicUrl(path);
  return NextResponse.json({data:{url:data.publicUrl,name:file.name,size:file.size}},{status:201});
 }
 const limit=await enforceRateLimit(request,'newsroom-media-upload',30,60*60);if(!limit.allowed)return limit.response!;
 if(file.size>MAX_IMAGE_SIZE)return NextResponse.json({error:'Image must be 10MB or smaller'},{status:400});
 const format=ALLOWED_TYPES[file.type];if(!format)return NextResponse.json({error:'Only JPEG, PNG, WebP and GIF images are allowed'},{status:400});
 const bytes=new Uint8Array(await file.arrayBuffer());if(detectImageFormat(bytes)!==format)return NextResponse.json({error:'The file content does not match a supported image type'},{status:400});
 const path=`images/${crypto.randomUUID()}.${format}`;
 const {error:uploadError}=await db.storage.from('campus-radar-media').upload(path,file,{contentType:file.type,cacheControl:'31536000',upsert:false});
 if(uploadError){console.error('Supabase Storage upload failed:',uploadError.message);return NextResponse.json({error:'Image upload failed. Please try again.'},{status:502});}
 const {data:publicData}=db.storage.from('campus-radar-media').getPublicUrl(path);const publicUrl=publicData.publicUrl;
 const {data,error}=await db.from('media').insert({public_id:path,url:publicUrl,secure_url:publicUrl,resource_type:'image',format,bytes:file.size,original_name:file.name.slice(0,255),folder:'campus-radar'}).select('*').single();
 if(error||!data){await db.storage.from('campus-radar-media').remove([path]);console.error('Could not save media metadata:',error?.message);return NextResponse.json({error:'Could not save uploaded image'},{status:500});}
 return NextResponse.json({data:toCamelCase(data)},{status:201});
}
