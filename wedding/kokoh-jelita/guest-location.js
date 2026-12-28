/* Explicit opt-in only: one position on button click, never background tracking. */
(()=>{
 const button=document.getElementById('share-gps'),clear=document.getElementById('clear-gps'),status=document.getElementById('gps-status');
 if(!button||!clear||!status)return;
 let position=null,generation=0;
 function reset(){generation++;position=null;button.disabled=false;clear.hidden=true;status.textContent='Lokasi belum dibagikan.';}
 clear.addEventListener('click',reset);
 button.addEventListener('click',async()=>{
  const request=++generation;position=null;button.disabled=true;clear.hidden=false;
  status.textContent='Menyiapkan permintaan izin lokasi…';
  try{
   if(!await window.dapritaCommentAudit?.gpsEnabled()){
    if(request===generation)status.textContent='GPS belum tersedia. Anda tetap bisa mengirim ucapan tanpa lokasi.';
    return;
   }
   if(request!==generation)return;
   if(!window.isSecureContext||!navigator.geolocation){status.textContent='Browser ini tidak mendukung berbagi lokasi. Ucapan tetap bisa dikirim.';return;}
   status.textContent='Izinkan akses lokasi jika Anda bersedia. Anda boleh menolak.';
   await new Promise(resolve=>navigator.geolocation.getCurrentPosition(p=>{
    if(request===generation){
     position={consent:true,purpose:'guestbook_security',notice_version:'gps-v1',
      latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy_m:p.coords.accuracy,captured_at:new Date(p.timestamp).toISOString()};
     status.textContent='Lokasi siap disertakan saat mengirim ucapan. Perkiraan akurasi ±'+Math.round(p.coords.accuracy)+' meter.';
    }
    resolve();
   },error=>{
    if(request===generation)status.textContent=error.code===1?'Izin lokasi ditolak. Anda tetap bisa mengirim ucapan.':'Lokasi belum berhasil diperoleh. Coba lagi atau kirim ucapan tanpa lokasi.';
    resolve();
   },{enableHighAccuracy:true,timeout:10000,maximumAge:0}));
  }catch{if(request===generation)status.textContent='Lokasi belum tersedia. Anda tetap bisa mengirim ucapan tanpa lokasi.';}
  finally{if(request===generation)button.disabled=false;}
 });
 window.dapritaGuestLocation={payload(){
  if(!position)return null;
  const age=Date.now()-Date.parse(position.captured_at);
  if(age>300000||age< -60000){reset();status.textContent='Lokasi sudah kedaluwarsa. Bagikan lagi jika bersedia, atau kirim tanpa lokasi.';return null;}
  return {...position};
 },clear:reset};
})();
