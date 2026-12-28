/* Optional security metadata, collected only when the RSVP is submitted. */
(()=>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),2500);
 const cookieReady=fetch('/api/comments',{credentials:'same-origin',cache:'no-store',signal:controller.signal})
  .then(r=>r.ok?r.json():{auditEnabled:false}).catch(()=>({auditEnabled:false})).finally(()=>clearTimeout(timer));
 const digest=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 async function fingerprint(){
  try{
   const config=await cookieReady;if(!config.auditEnabled||!crypto.subtle)return null;
   const summary={screen:`${screen.width}x${screen.height}`,viewport:`${innerWidth}x${innerHeight}`,
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'',language:(navigator.language||'').slice(0,160),platform:(navigator.platform||'').slice(0,160)};
   const parts={...summary,ratio:devicePixelRatio,languages:[...(navigator.languages||[])].slice(0,8),touch:navigator.maxTouchPoints||0,
    cores:navigator.hardwareConcurrency??null,memory:navigator.deviceMemory??null};
   const canvas=document.createElement('canvas');canvas.width=180;canvas.height=40;
   const ctx=canvas.getContext('2d');if(ctx){ctx.fillStyle='#431728';ctx.fillRect(0,0,180,40);ctx.font='14px sans-serif';ctx.fillStyle='#faf5eb';ctx.fillText('Daprita RSVP',8,25);parts.canvas=await digest(canvas.toDataURL())}
   try{const glCanvas=document.createElement('canvas');glCanvas.width=2;glCanvas.height=2;const gl=glCanvas.getContext('webgl');if(gl){gl.clearColor(.15,.3,.6,1);gl.clear(gl.COLOR_BUFFER_BIT);const pixels=new Uint8Array(16);gl.readPixels(0,0,2,2,gl.RGBA,gl.UNSIGNED_BYTE,pixels);parts.webgl=await digest(Array.from(pixels).join(','));gl.getExtension('WEBGL_lose_context')?.loseContext()}}catch{}
   return {hash:await digest(JSON.stringify(parts)),summary};
  }catch{return null}
 }
 window.dapritaCommentAudit={fingerprint,gpsEnabled:async()=>((await cookieReady).gpsEnabled===true)};
})();
