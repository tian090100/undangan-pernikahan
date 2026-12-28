// Local visual QA only. No Supabase access, no real credentials, no network writes.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../../dist-production');
const fixture={id:'00000000-0000-4000-8000-000000000001',name:'Tamu fixture',message:'Ucapan sopan untuk pengujian privat.',created_at:'2026-12-27T03:04:05.123Z',moderation_status:'held',ip_address:'192.0.2.10',visitor_id:'00000000-0000-4000-8000-000000000002',fingerprint_hash:'a'.repeat(64),fingerprint_summary:{timezone:'Asia/Jakarta'},user_agent:'Browser pengujian',match_reasons:[{type:'keyword',reason:'Fixture moderasi'}],evidence_preserved:true};
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/comment-admin'){
  let text='';for await(const chunk of req)text+=chunk;let b;try{b=JSON.parse(text)}catch{res.writeHead(400);return res.end('{}')}
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
  if(b.action==='login'){if(b.username!=='fixture'||b.password!=='fixture'){res.writeHead(401);return res.end('{}')}return res.end(JSON.stringify({token:'f'.repeat(64)}))}
  if(b.token!=='f'.repeat(64)){res.writeHead(401);return res.end('{}')}
  return res.end(JSON.stringify(b.action==='list'?{comments:[fixture]}:b.action==='watchlist'?{watchlist:[]}:{ok:true}));
 }
 let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end()}
 try{if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');const ext=path.extname(file);res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.jpg':'image/jpeg','.png':'image/png'})[ext]||'application/octet-stream');res.end(fs.readFileSync(file))}catch{res.writeHead(404);res.end('Not found')}
}).listen(4186,'127.0.0.1',()=>console.log('Fixture-only preview: http://127.0.0.1:4186/admin/comment-audit/ (login fixture/fixture)'));
