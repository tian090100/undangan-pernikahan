/* Location is requested once, when the guest opens the invitation. The browser
   permission prompt is the consent step; denial, timeout or an unavailable
   sensor never blocks opening the invitation or sending the RSVP. Coordinates
   live only in memory, are never persisted, and are attached on submit. */
(()=>{
 const openButton=document.getElementById('open-invitation');
 let position=null,generation=0,requested=false,consentGranted=false;
 function fresh(){
  if(!position)return null;
  const age=Date.now()-Date.parse(position.captured_at);
  if(age>300000||age<-60000){position=null;return null;}
  return {...position};
 }
 function acquire(request){
  return new Promise(resolve=>{
   navigator.geolocation.getCurrentPosition(p=>{
    if(request===generation){
     consentGranted=true;
     position={consent:true,purpose:'guestbook_security',notice_version:'gps-v1',
      latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy_m:p.coords.accuracy,
      captured_at:new Date(p.timestamp).toISOString()};
    }
    resolve();
   },()=>resolve(),{enableHighAccuracy:true,timeout:10000,maximumAge:0});
  });
 }
 async function requestOnce(){
  if(requested)return;
  requested=true;
  const request=++generation;
  try{
   if(!await window.dapritaCommentAudit?.gpsEnabled())return;
   if(request!==generation||!window.isSecureContext||!navigator.geolocation)return;
   await acquire(request);
  }catch{}
 }
 openButton?.addEventListener('click',()=>requestOnce(),{once:true});
 window.dapritaGuestLocation={
  payload:fresh,
  async payloadForSubmit(){
   const current=fresh();
   if(current)return current;
   // The guest may browse for more than five minutes before submitting. Only
   // refresh silently when permission is already granted, so submitting never
   // triggers a second permission prompt.
   if(!consentGranted||!navigator.geolocation||!navigator.permissions?.query)return null;
   try{
    const permission=await navigator.permissions.query({name:'geolocation'});
    if(permission.state!=='granted')return null;
   }catch{return null;}
   await acquire(++generation);
   return fresh();
  },
  clear(){generation++;position=null;}
 };
})();
