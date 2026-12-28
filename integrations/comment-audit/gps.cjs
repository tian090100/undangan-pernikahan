'use strict';
// Browser data is consented, client-reported metadata, never verified identity.
function gps(value,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 try{if(Buffer.byteLength(JSON.stringify(value))>1024)return null;}catch{return null;}
 if(value.consent!==true||value.purpose!=='guestbook_security'||value.notice_version!=='gps-v1')return null;
 for(const key of ['latitude','longitude','accuracy_m'])if(typeof value[key]!=='number'||!Number.isFinite(value[key]))return null;
 if(Math.abs(value.latitude)>90||Math.abs(value.longitude)>180||value.accuracy_m<0||value.accuracy_m>100000)return null;
 if(typeof value.captured_at!=='string')return null;
 const time=Date.parse(value.captured_at);if(!Number.isFinite(time)||now-time>300000||time-now>60000)return null;
 return {consent:true,purpose:'guestbook_security',notice_version:'gps-v1',latitude:value.latitude,
  longitude:value.longitude,accuracy_m:value.accuracy_m,captured_at:new Date(time).toISOString(),source:'browser_geolocation'};
}
module.exports={gps};
