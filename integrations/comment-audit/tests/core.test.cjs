const {test}=require('node:test'),assert=require('node:assert/strict');
const c=require('../core.cjs');
test('trusted Vercel IP only; ignores forged payload, Cloudflare headers and ambiguous proxy chains',()=>{
 assert.deepEqual(c.ipFromRequest({headers:{'x-forwarded-for':'192.0.2.8','cf-connecting-ip':'203.0.113.2'},body:{ip:'198.51.100.5'}},{VERCEL:'1'}),{ip:'192.0.2.8',source:'vercel:x-forwarded-for'});
 for(const headers of [{'cf-connecting-ip':'192.0.2.1'},{'x-forwarded-for':'192.0.2.1, 198.51.100.2'},{'x-forwarded-for':'garbage'}])assert.equal(c.ipFromRequest({headers},{VERCEL:'1'}).ip,null);
 assert.equal(c.ipFromRequest({headers:{'x-forwarded-for':'192.0.2.1'}},{}).ip,null);
 assert.equal(c.ipFromRequest({headers:{'x-forwarded-for':'2001:db8::1'}},{VERCEL:'1'}).ip,'2001:db8::1');
});
test('CIDR boundaries, IPv4, IPv6, mapped addresses and invalid inputs',()=>{
 for(const ip of ['27.121.112.0','27.121.112.176','27.121.112.255'])assert(c.inCidr(ip,'27.121.112.0/24'));
 for(const ip of ['27.121.111.255','27.121.113.0'])assert(!c.inCidr(ip,'27.121.112.0/24'));
 assert(c.inCidr('2001:db8:1234::5','2001:db8::/32'));assert(!c.inCidr('2001:db9::1','2001:db8::/32'));
 assert(c.inCidr('::ffff:192.0.2.1','::ffff:192.0.2.0/120'));
 for(const cidr of ['invalid','192.0.2.0/33','::/129','192.0.2.0/-1','192.0.2.0/24/1'])assert(!c.inCidr('192.0.2.1',cidr));
});
test('watchlist matches all supported types, ignores inactive and blank keyword',()=>{
 const rows=[['ip','192.0.2.1'],['cidr','192.0.2.0/24'],['visitor','a'],['fingerprint','f'.repeat(64)],['keyword','BAYAR   HUTANG']].map(([type,value],i)=>({id:i,type,value,is_active:true,reason:'test'}));
 assert.equal(c.matchWatchlist(rows,{ip:'192.0.2.1',visitor_id:'a',fingerprint:{hash:'f'.repeat(64)}},{message:'Tolong BAYAR\n hutang sekarang'}).length,5);
 assert.equal(c.matchWatchlist([{type:'keyword',value:' ',is_active:true},{type:'ip',value:'192.0.2.1',is_active:false}],{ip:'192.0.2.1'},{message:'hello'}).length,0);
});
test('fingerprint limits and whitelist: invalid payload becomes null',()=>{
 const good={hash:'a'.repeat(64),summary:{screen:'390x844',viewport:'390x844',timezone:'Asia/Jakarta',language:'id-ID',platform:'iPhone',rawCanvas:'not stored'}};
 assert(!('rawCanvas'in c.fingerprint(good).summary));
 for(const bad of [null,[],{...good,hash:'z'.repeat(64)},{...good,summary:{...good.summary,screen:'x'.repeat(161)}},{...good,padding:'x'.repeat(5000)}])assert.equal(c.fingerprint(bad),null);
});
test('visitor cookie is signed, private, secure, first-party and lasts 180 days',()=>{
 const secret='s'.repeat(48),ids=c.identities({headers:{}},secret);
 assert.equal(ids.setCookies.length,2);assert(ids.setCookies[0].includes('Max-Age=15552000'));
 for(const cookie of ids.setCookies)for(const flag of ['Secure','HttpOnly','SameSite=Lax','Path=/'])assert(cookie.includes(flag));
 const cookie=ids.setCookies.map(s=>s.split(';')[0]).join('; ');
 const next=c.identities({headers:{cookie}},secret);assert.equal(next.visitor_id,ids.visitor_id);assert.equal(next.session_id,ids.session_id);assert.equal(next.setCookies.length,0);
 assert.notEqual(c.identities({headers:{cookie:cookie.replace(ids.visitor_id,'0'.repeat(36))}},secret).visitor_id,ids.visitor_id);
});
test('page metadata only permits this invitation and stores only the guest query',()=>{
 const p=c.pageMetadata('https://www.daprita.web.id/wedding/kokoh-jelita/?to=A%20%26%20B&password=secret#gallery');assert.equal(p.guest_label,'A & B');assert(!p.page_url.includes('?'));
 assert.equal(c.pageMetadata('https://evil.example/?to=Jane').guest_label,null);
});
test('CSV evidence cannot execute spreadsheet formulas',()=>{for(const s of ['=HYPERLINK("evil")',' +1','@SUM(1)','-5'])assert(c.csvCell(s).startsWith('"\''));assert.equal(c.csvCell('a"b'),'"a""b"')});
