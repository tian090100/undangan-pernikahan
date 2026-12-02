const params = new URLSearchParams(location.search);
const guest = (params.get('to') || 'Tamu Undangan').trim().slice(0,160) || 'Tamu Undangan';
document.getElementById('guest-name').textContent = guest;
const music = document.getElementById('christmas-music');
const musicToggle = document.getElementById('music-toggle');
music.volume = 0.55;
const syncMusic = () => {
  const playing = !music.paused;
  musicToggle.classList.toggle('is-playing', playing);
  musicToggle.setAttribute('aria-pressed', String(playing));
  musicToggle.setAttribute('aria-label', playing ? 'Jeda musik' : 'Putar musik');
};
music.addEventListener('play', syncMusic);
music.addEventListener('pause', syncMusic);
music.addEventListener('error', syncMusic);
musicToggle.addEventListener('click', () => {
  if (music.paused) music.play().catch(syncMusic);
  else music.pause();
});
document.getElementById('open').addEventListener('click', () => {
  document.getElementById('invitation').hidden = false;
  document.getElementById('sampul').hidden = true;
  musicToggle.hidden = false;
  music.play().catch(syncMusic);
  window.scrollTo(0,0);
  const heading = document.querySelector('#undangan h2');
  heading.setAttribute('tabindex','-1'); heading.focus({preventScroll:true});
});
document.getElementById('calendar').addEventListener('click', () => {
  const text = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DAPRITA//NATURE Natal 2026//ID','BEGIN:VEVENT','UID:nature-natal-2026@daprita.web.id','DTSTAMP:20261202T000000Z','DTSTART:20261206T090000Z','SUMMARY:Perayaan Natal NATURE Se-Jabodetabek 2026','LOCATION:Gedung Graha Dirgantara','DESCRIPTION:Menjadi Terang dan Berdampak. Pukul 16.00 WIB s.d. selesai.','URL:https://maps.app.goo.gl/qMDxNgcQA6gLBnAC9','END:VEVENT','END:VCALENDAR',''].join('\r\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='Natal-NATURE-2026.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
document.getElementById('share').addEventListener('click',async()=>{
  const status=document.getElementById('status');
  const text=`Shalom,\n\nDengan sukacita kami mengundang Bapak/Ibu/Saudara/i ${guest} untuk hadir dalam Perayaan Natal NATURE Se-Jabodetabek 2026.\n\nMinggu, 6 Desember 2026\nPukul 16.00 WIB s.d. selesai\nGedung Graha Dirgantara\nTema: Menjadi Terang dan Berdampak\n\nLokasi: https://maps.app.goo.gl/qMDxNgcQA6gLBnAC9?g_st=ic\n\nUndangan: ${location.href}\n\nTuhan Yesus memberkati.\nPanitia Natal 2026 NATURE Se-Jabodetabek`;
  try{if(navigator.share){await navigator.share({title:'Perayaan Natal NATURE 2026',text});}else{await navigator.clipboard.writeText(text);status.textContent='Pesan dan tautan undangan berhasil disalin.';}}
  catch(error){if(error.name!=='AbortError')status.textContent='Belum berhasil dibagikan. Silakan salin tautan dari browser.';}
});
