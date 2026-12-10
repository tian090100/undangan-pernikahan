const $=s=>document.querySelector(s);
const recipient=new URLSearchParams(location.search).get('to');
if(recipient){$('#guest-name').textContent=recipient.slice(0,100);$('#name').value=recipient.slice(0,100)}
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
$('#open-invitation').addEventListener('click',()=>{
 const button=$('#open-invitation'),invitation=$('#invitation'),veil=$('.opening-veil');button.disabled=true;
 const prepare=()=>{$('#home').hidden=true;invitation.hidden=false;invitation.inert=true;window.scrollTo({top:0,behavior:'instant'});document.body.classList.add('invitation-open');syncNavigation()};
 const finish=()=>{veil.hidden=true;invitation.inert=false;document.body.classList.remove('sealed','curtain-opening','curtain-unfold');$('#pembuka').setAttribute('tabindex','-1');$('#pembuka').focus({preventScroll:true});initReveals();syncNavigation()};
 if(reduced){prepare();finish();return}
 document.body.classList.add('curtain-opening');
 setTimeout(()=>{prepare();document.body.classList.add('curtain-unfold')},450);
 setTimeout(finish,3150);
},{once:true});
function initReveals(){if(!('IntersectionObserver' in window)||reduced)return;const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('visible');observer.unobserve(e.target)}}),{threshold:.05});document.querySelectorAll('.reveal').forEach(e=>{e.classList.add('js-reveal');observer.observe(e)})}
const wedding=new Date('2027-01-05T09:00:00+07:00');
function countdown(){const remaining=Math.max(0,wedding-Date.now());const total=Math.floor(remaining/1000);$('#days').textContent=String(Math.floor(total/86400)).padStart(2,'0');$('#hours').textContent=String(Math.floor(total/3600)%24).padStart(2,'0');$('#minutes').textContent=String(Math.floor(total/60)%60).padStart(2,'0');$('#seconds').textContent=String(total%60).padStart(2,'0');if(!remaining)$('#countdown-caption').textContent='Hari bahagia telah tiba.'}countdown();setInterval(countdown,1000);
$('#calendar').addEventListener('click',()=>{const data=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Kokoh Jelita//Wedding//ID','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:kokoh-jelita-pemberkatan-20270105@invitation','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,''),'DTSTART:20270105T020000Z','SUMMARY:Pernikahan Kokoh dan Jelita','LOCATION:Gereja Khatolik St. Yohanes\, Desa Sihikkit\, Humbang Hasundutan','DESCRIPTION:Pemberkatan pukul 09.00 WIB. Resepsi dan adat pukul 12.00 WIB di Desa Sihikkit.','END:VEVENT','END:VCALENDAR'].join('\r\n');const url=URL.createObjectURL(new Blob([data],{type:'text/calendar;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Kokoh-Jelita-5-Januari-2027.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
const photos=[{n:'05'},{n:'10'},{n:'07'},{n:'09'},{n:'03'},{n:'12'},{n:'06'},{n:'13'},{n:'01'},{n:'04'},{n:'08'},{n:'14'},{n:'02'},{n:'11'},{n:'15'}];
let current=0;let lastPhotoButton;
function showPhoto(index){current=(index+photos.length)%photos.length;$('#lightbox-image').src=`assets/photo-${photos[current].n}.jpg`;$('#lightbox-caption').textContent=`${current+1} / ${photos.length}`}
photos.forEach((p,i)=>{const b=document.createElement('button');b.className='gallery-button';b.setAttribute('aria-label',`Perbesar foto Kokoh dan Jelita ${i+1}`);const img=document.createElement('img');img.src=`assets/photo-${p.n}.jpg`;img.alt=`Kenangan Kokoh dan Jelita ${i+1}`;img.loading='lazy';const zoom=document.createElement('span');zoom.className='zoom';zoom.textContent='+';zoom.setAttribute('aria-hidden','true');b.append(img,zoom);b.addEventListener('click',()=>{lastPhotoButton=b;showPhoto(i);$('#lightbox').showModal()});$('#gallery-grid').append(b)});
$('.close-lightbox').addEventListener('click',()=>$('#lightbox').close());$('#lightbox').addEventListener('close',()=>lastPhotoButton?.focus());$('#next-photo').addEventListener('click',()=>showPhoto(current+1));$('#previous-photo').addEventListener('click',()=>showPhoto(current-1));$('#lightbox').addEventListener('keydown',e=>{if(e.key==='ArrowRight')showPhoto(current+1);if(e.key==='ArrowLeft')showPhoto(current-1)});$('#lightbox').addEventListener('click',e=>{if(e.target===$('#lightbox'))$('#lightbox').close()});
$('#copy-address').addEventListener('click',async()=>{const address='JELITA\nGaperta 12 No. K47, Medan Helvetia, Kota Medan';try{await navigator.clipboard.writeText(address);$('#copy-status').textContent='Alamat berhasil disalin.'}catch{$('#copy-status').textContent='Silakan pilih dan salin alamat di atas.'}});
$('#attendance').addEventListener('change',()=>{$('#party-field').hidden=$('#attendance').value!=='Hadir'});
