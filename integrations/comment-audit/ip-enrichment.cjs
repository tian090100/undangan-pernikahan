'use strict';
const net=require('node:net');
const {inCidr}=require('./core.cjs');
function publicIp(ip){
 const type=net.isIP(ip||'');
 if(type===4)return !['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3'].some(c=>inCidr(ip,c));
 return type===6&&inCidr(ip,'2000::/3')&&!['2001::/23','2001:db8::/32','3fff::/20'].some(c=>inCidr(ip,c));
}
const text=v=>typeof v==='string'?v.slice(0,200):null;
const number=v=>Number.isSafeInteger(v)&&v>0?v:null;
// Bounded warm-instance cache; persisted per-comment snapshots remain authoritative.
// Provider 429 is respected even across different IPs within this instance.
function createEnricher(){
 const cache=new Map();let blockedUntil=0;
 return async function enrich(ip,env,fetcher=fetch){
  if(!publicIp(ip))return {status:'skipped',reason:'not_public_ip'};
  const provider=env.AUDIT_IP_PROVIDER;
  if(!['ipwhois','ipinfo'].includes(provider)||provider==='ipinfo'&&!env.AUDIT_IP_API_KEY)return {status:'skipped'};
  const now=Date.now(),key=provider+':'+ip;
  const cached=cache.get(key);if(cached&&cached.expires>now)return {...cached.snapshot};
  if(blockedUntil>now)return {status:'failed',reason:'rate_limited',retry_after:new Date(blockedUntil).toISOString()};
  // Free ipwho.is deliberately never receives a key, never upgrades to a paid host.
  const url=provider==='ipwhois'?`https://ipwho.is/${encodeURIComponent(ip)}?fields=ip,success,connection,city,region,country`:
   `https://ipinfo.io/${encodeURIComponent(ip)}/json?token=${encodeURIComponent(env.AUDIT_IP_API_KEY)}`;
  let snapshot;
  try{
   const r=await fetcher(url,{signal:AbortSignal.timeout(4000),redirect:'error'});
   if(r.status===429){
    const raw=r.headers?.get('retry-after'),seconds=Number(raw);
    const delay=raw&&Number.isFinite(seconds)?seconds*1000:Date.parse(raw)-now;
    blockedUntil=now+Math.max(60000,Math.min(86400000,Number.isFinite(delay)&&delay>0?delay:86400000));
    snapshot={status:'failed',reason:'rate_limited',retry_after:new Date(blockedUntil).toISOString()};
   }else{
    if(!r.ok)throw Error('provider');const j=await r.json();
    if(!j||typeof j!=='object'||j.success===false||j.error||j.bogon)throw Error('provider');
    if(provider==='ipwhois'&&(j.success!==true||!net.isIP(j.ip||'')||!inCidr(ip,j.ip+'/'+(net.isIP(j.ip)===6?128:32))))throw Error('provider');
    const asn=provider==='ipwhois'?number(j.connection?.asn):number(Number(/^AS(\d+)\b/.exec(j.org||'')?.[1]));
    snapshot={status:'done',provider,snapshot_at:new Date().toISOString(),asn,
     isp:text(j.connection?.isp??j.org),city:text(j.city),region:text(j.region),country:text(j.country),
     // Free provider does not supply security intelligence. Unknown stays null.
     vpn:null,proxy:null};
   }
  }catch{snapshot={status:'failed',reason:'provider_unavailable',retry_after:new Date(now+15*60000).toISOString()};}
  if(cache.size>=1000)cache.delete(cache.keys().next().value);
  const expires=snapshot.status==='done'?now+86400000:Date.parse(snapshot.retry_after);
  cache.set(key,{snapshot,expires});return {...snapshot};
 };
}
module.exports={publicIp,createEnricher,enrich:createEnricher()};
