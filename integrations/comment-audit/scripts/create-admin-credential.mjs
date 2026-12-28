// Local provisioning helper. Does not access production or print a password.
// Produces an ignored private credential file and a bcrypt hash for DB provisioning.
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const directory=new URL('../../../release-private/',import.meta.url);
const jsonPath=new URL('daprita-admin.json',directory),textPath=new URL('daprita-admin-credentials.txt',directory);
let exists=false;try{await access(jsonPath);exists=true;}catch{}
if(exists)throw Error('Private credential already exists; refusing to rotate it implicitly.');
const password=randomBytes(32).toString('base64url');
const db=new PGlite({extensions:{pgcrypto}});
let hash;try{
 await db.exec('create extension pgcrypto;');
 hash=(await db.query("select crypt($1,gen_salt('bf',12)) as hash",[password])).rows[0].hash;
}finally{await db.close();}
await mkdir(directory,{recursive:true});
await writeFile(jsonPath,JSON.stringify({username:'daprita',password,password_hash:hash,url:'https://www.daprita.web.id/admin/comment-audit/',created_at:new Date().toISOString()},null,2),{flag:'wx'});
await writeFile(textPath,'Admin audit ucapan Daprita\nURL: https://www.daprita.web.id/admin/comment-audit/\nUsername: daprita\nPassword: '+password+'\n\nRahasia: hanya untuk pengelola. Jangan unggah file ini ke Git atau kirim ke tamu.\n',{flag:'wx'});
console.log('Private credentials created at '+fileURLToPath(textPath)+'; password not printed.');
