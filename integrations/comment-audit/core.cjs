'use strict';
const net=require('node:net');
const crypto=require('node:crypto');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function header(req,key){const v=req.headers?.[key];return typeof v==='string'?v:''}
function ipFromRequest(req,env){
  // The supported production ingress is Vercel, which overwrites x-forwarded-for.
  // CF headers, socket ports and client payload fields are never used as visitor IPs.
  if(env.VERCEL!=='1')return {ip:null,source:null};
  const value=header(req,'x-forwarded-for').trim();
  return net.isIP(value)?{ip:value,source:'vercel:x-forwarded-for'}:{ip:null,source:null};
}
function ipNumber(ip){
 const version=net.isIP(ip);if(!version)return null;
 if(version===4)return {bits:32,value:ip.split('.').reduce((a,v)=>(a<<8n)+BigInt(v),0n)};
 let value=ip.toLowerCase();
 if(value.includes('.')){const pos=value.lastIndexOf(':');const v4=ipNumber(value.slice(pos+1));value=value.slice(0,pos)+':'+(v4.value>>16n).toString(16)+':'+(v4.value&65535n).toString(16)}
 const halves=value.split('::'),left=halves[0]?halves[0].split(':'):[],right=halves[1]?halves[1].split(':'):[];
 const groups=halves.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
 return {bits:128,value:groups.reduce((a,v)=>(a<<16n)+BigInt('0x'+v),0n)};
}
function inCidr(ip,cidr){try{const [network,prefix,...extra]=cidr.split('/');const a=ipNumber(ip),b=ipNumber(network);const n=Number(prefix);if(extra.length||prefix===undefined||!/^\d+$/.test(prefix)||!a||!b||a.bits!==b.bits||n<0||n>a.bits)return false;const shift=BigInt(a.bits-n);return a.value>>shift===b.value>>shift}catch{return false}}
const normalized=s=>String(s??'').toLowerCase().replace(/\s+/gu,' ').trim();
function matchWatchlist(rows,meta,comment){return rows.filter(r=>r.is_active).filter(r=>{
 switch(r.type){case 'ip':return !!meta.ip&&ipNumber(meta.ip)?.bits===ipNumber(r.value)?.bits&&ipNumber(meta.ip)?.value===ipNumber(r.value)?.value;
 case 'cidr':return !!meta.ip&&inCidr(meta.ip,r.value);
 case 'fingerprint':return !!meta.fingerprint?.hash&&meta.fingerprint.hash===r.value.toLowerCase();
 case 'visitor':return !!meta.visitor_id&&meta.visitor_id===r.value.toLowerCase();
 case 'keyword':return normalized(r.value)!==''&&normalized(comment.message).includes(normalized(r.value));default:return false}
 }).map(r=>({id:r.id,type:r.type,value:r.value,reason:r.reason}));}
function fingerprint(value){
 try{if(!value||Array.isArray(value)||typeof value!=='object'||JSON.stringify(value).length>4096||typeof value.hash!=='string'||!/^\w{64}$/.test(value.hash)||!/^[a-f0-9]{64}$/i.test(value.hash))return null;
 const s=value.summary;if(!s||typeof s!=='object'||Array.isArray(s))return null;
 const out={};for(const key of ['screen','viewport','timezone','language','platform']){if(typeof s[key]!=='string'||s[key].length>160)return null;out[key]=s[key]}
 return {hash:value.hash.toLowerCase(),summary:out};}catch{return null}
}
function signedId(id,secret){return id+'.'+crypto.createHmac('sha256',secret).update(id).digest('hex')}
function verifiedId(value,secret){if(typeof value!=='string')return null;const [id,mac,...extra]=value.split('.');if(extra.length||!uuid.test(id)||!/^[a-f0-9]{64}$/.test(mac||''))return null;const expected=signedId(id,secret).split('.')[1];return crypto.timingSafeEqual(Buffer.from(mac),Buffer.from(expected))?id:null}
function identities(req,secret){if(typeof secret!=='string'||secret.length<32)throw Error('cookie_secret_missing');
 const cookies={};for(const item of header(req,'cookie').split(';')){const i=item.indexOf('=');if(i>0)cookies[item.slice(0,i).trim()]=item.slice(i+1).trim()}
 const set=[];function get(name,maxAge){let id=verifiedId(cookies[name],secret);if(!id){id=crypto.randomUUID();set.push(`${name}=${signedId(id,secret)}; Path=/; HttpOnly; Secure; SameSite=Lax${maxAge?'; Max-Age='+maxAge:''}`)}return id}
 return {visitor_id:get('daprita_visitor',180*86400),session_id:get('daprita_session'),setCookies:set};
}
function pageMetadata(value){const out={invitation_id:'kokoh-jelita',page_url:'https://www.daprita.web.id/wedding/kokoh-jelita/',guest_label:null};
 try{const url=new URL(typeof value==='string'?value:'');if(!['https://www.daprita.web.id','https://daprita.web.id'].includes(url.origin)||url.pathname!=='/wedding/kokoh-jelita/')return out;out.guest_label=(url.searchParams.get('to')||'').slice(0,200)||null;out.page_url=url.origin+url.pathname}catch{}return out;
}
function validComment(b){return !!b&&uuid.test(b.id||'')&&typeof b.name==='string'&&b.name.trim().length>0&&b.name.length<=100&&typeof b.message==='string'&&b.message.length<=1500&&['Hadir','Belum dapat memastikan','Berhalangan hadir'].includes(b.attendance)&&Number.isInteger(b.guests)&&b.guests>=0&&b.guests<=99}
function csvCell(value){let s=value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);if(/^[\s]*[=+@\-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
module.exports={uuid,header,ipFromRequest,inCidr,normalized,matchWatchlist,fingerprint,identities,pageMetadata,validComment,csvCell};
