const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {Pool}=require('pg');
const {PrismaClient}=require('@prisma/client');
const {PrismaPg}=require('@prisma/adapter-pg');
const bcrypt=require('bcrypt');
test('internal chat: 1 to 1 privacy, unread, 30-day window with history, announcements by role',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const source=new URL(process.env.TEST_DATABASE_URL);assert(['localhost','127.0.0.1','[::1]'].includes(source.hostname));
 const admin=new Pool({connectionString:source.toString()}),name=`cedin_chat_${process.pid}`;let created=false,pool,prisma,server;const uploadDir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'chat-up-'));
 try{
 await admin.query(`CREATE DATABASE "${name}"`);created=true;const url=new URL(source);url.pathname='/'+name;pool=new Pool({connectionString:url.toString()});pool.on('error',()=>{}); // idle clients killed by DROP DATABASE at teardown
 for(const dir of fs.readdirSync(path.join(__dirname,'../prisma/migrations')).sort()){const file=path.join(__dirname,'../prisma/migrations',dir,'migration.sql');if(fs.existsSync(file))await pool.query(fs.readFileSync(file,'utf8'));}
 prisma=new PrismaClient({adapter:new PrismaPg(pool)});global.prisma=prisma;
 Object.assign(process.env,{UPLOAD_DIR:uploadDir,JWT_SECRET:'synthetic-chat-secret',DATABASE_URL:url.toString(),NODE_ENV:'test',NOTIFICATIONS_ENABLED:'false'});
 const password='SyntheticOnly123!',passwordHash=await bcrypt.hash(password,4);
 const user=(email,role,isActive=true)=>prisma.user.create({data:{fullName:email,email,passwordHash,role,isActive}});
 const adminUser=await user('admin@x.invalid','ADMIN'),sec=await user('sec@x.invalid','SECRETARY'),doc=await user('doc@x.invalid','PROFESSIONAL'),doc2=await user('doc2@x.invalid','PROFESSIONAL'),gone=await user('gone@x.invalid','PROFESSIONAL',false);
 const patient=await prisma.patient.create({data:{firstName:'Syn',lastName:'Patient',identifier:'CHAT-1'}});
 const {app}=require('../dist/app');server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/internal-chat`;
 const login=async u=>{const r=await fetch(base.replace('/internal-chat','/auth/login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier:u.email,password})});assert.equal(r.status,200);return(await r.json()).token;};
 const tA=await login(adminUser),tS=await login(sec),tD=await login(doc),tD2=await login(doc2);
 const call=async(token,method,p,body)=>{const r=await fetch(base+p,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});return{status:r.status,body:await r.json()};};
 assert.equal((await fetch(base+'/unread')).status,401);
 // Directorio: activos, sin uno mismo.
 const users=(await call(tS,'GET','/users')).body.map(u=>u.id);assert(users.includes(doc.id));assert(!users.includes(sec.id));assert(!users.includes(gone.id));
 // Envío: validaciones.
 assert.equal((await call(tS,'POST','/messages',{recipientId:doc.id,content:'   '})).status,400);
 assert.equal((await call(tS,'POST','/messages',{recipientId:sec.id,content:'hola'})).status,400);
 assert.equal((await call(tS,'POST','/messages',{recipientId:gone.id,content:'hola'})).status,404);
 assert.equal((await call(tS,'POST','/messages',{recipientId:doc.id,content:'hola',patientId:'nope'})).status,404);
 const m1=await call(tS,'POST','/messages',{recipientId:doc.id,content:'¿Ya llegó?',patientId:patient.id});assert.equal(m1.status,201);assert.equal(m1.body.patient.lastName,'Patient');
 await call(tS,'POST','/messages',{recipientId:doc.id,content:'Está en sala'});
 await call(tD2,'POST','/messages',{recipientId:doc.id,content:'Entre médicos'});
 // No leídos y lista de conversaciones del receptor.
 assert.deepEqual((await call(tD,'GET','/unread')).body,{messages:3,announcements:0,total:3});
 const conv=(await call(tD,'GET','/conversations')).body;assert.equal(conv.length,2);
 const withSec=conv.find(c=>c.user.id===sec.id);assert.equal(withSec.unread,2);assert.equal(withSec.lastMessage.content,'Está en sala');assert.equal(withSec.lastMessage.fromMe,false);
 // Privacidad: ADMIN no ve la conversación ajena, ni la puede marcar.
 assert.equal((await call(tA,'GET','/conversations')).body.length,0);
 assert.equal((await call(tA,'GET',`/messages/${doc.id}`)).body.messages.length,0);
 assert.equal((await call(tA,'POST',`/messages/${sec.id}/read`)).body.updated,0);
 // Leer la conversación con secretaría solo baja esos no leídos.
 const thread=(await call(tD,'GET',`/messages/${sec.id}`)).body;assert.deepEqual(thread.messages.map(m=>m.content),['¿Ya llegó?','Está en sala']);assert.equal(thread.hasOlder,false);
 assert.equal((await call(tD,'POST',`/messages/${sec.id}/read`)).body.updated,2);
 assert.equal((await call(tD,'GET','/unread')).body.messages,1);
 assert.equal((await call(tS,'GET',`/messages/${doc.id}`)).body.messages[0].readAt!==null,true);
 // Ventana de 30 días: lo viejo no se muestra pero se puede cargar.
 await prisma.internalMessage.create({data:{senderId:sec.id,recipientId:doc.id,content:'Mensaje viejo',createdAt:new Date(Date.now()-40*864e5),readAt:new Date()}});
 const recent=(await call(tD,'GET',`/messages/${sec.id}`)).body;assert.equal(recent.messages.length,2);assert.equal(recent.hasOlder,true);
 const older=(await call(tD,'GET',`/messages/${sec.id}?before=${encodeURIComponent(recent.messages[0].createdAt)}`)).body;assert.deepEqual(older.messages.map(m=>m.content),['Mensaje viejo']);assert.equal(older.hasOlder,false);
 assert.equal((await call(tD,'GET',`/messages/${sec.id}?before=no-es-fecha`)).status,400);
 // Historial con muchas filas en el mismo milisegundo: el cursor fecha+id no saltea ninguna.
 const same=new Date(Date.now()-50*864e5);await prisma.internalMessage.createMany({data:Array.from({length:51},(_,i)=>({senderId:doc2.id,recipientId:sec.id,content:`igual ${i}`,createdAt:same,readAt:same}))});
 const empty=(await call(tS,'GET',`/messages/${doc2.id}`)).body;assert.equal(empty.messages.length,0);assert.equal(empty.hasOlder,true);
 const p1=(await call(tS,'GET',`/messages/${doc2.id}?before=${encodeURIComponent(new Date(Date.now()-30*864e5).toISOString())}`)).body;assert.equal(p1.messages.length,50);assert.equal(p1.hasOlder,true);
 const p2=(await call(tS,'GET',`/messages/${doc2.id}?before=${encodeURIComponent(p1.messages[0].createdAt)}&beforeId=${p1.messages[0].id}`)).body;assert.equal(p2.messages.length,1);assert.equal(p2.hasOlder,false);
 assert.equal(new Set([...p1.messages,...p2.messages].map(m=>m.content)).size,51);
 // La lista de conversaciones toma el último mensaje por persona, sin depender del volumen.
 const secConv=(await call(tS,'GET','/conversations')).body;assert.deepEqual(secConv.map(c=>c.user.id).sort(),[doc.id,doc2.id].sort());assert.equal(secConv[0].user.id,doc.id);
 // Adjuntos: el texto es opcional, solo emisor y receptor descargan, sin acceso por /uploads.
 const send=(token,fields,file)=>{const f=new FormData();for(const[k,v]of Object.entries(fields))f.append(k,v);if(file)f.append('file',new Blob([file.data],{type:file.type}),file.name);return fetch(base+'/messages',{method:'POST',headers:{Authorization:'Bearer '+token},body:f}).then(async r=>({status:r.status,body:await r.json()}));};
 const pdf={data:'%PDF-1.4 sintetico',type:'application/pdf',name:'estudio.pdf'};
 assert.equal((await send(tS,{recipientId:doc.id})).status,400);
 assert.equal((await send(tS,{recipientId:doc.id},{data:'MZ',type:'application/x-msdownload',name:'virus.exe'})).status,400);
 const att=await send(tS,{recipientId:doc.id,patientId:''},pdf);assert.equal(att.status,201);assert.equal(att.body.attachmentName,'estudio.pdf');assert.equal(att.body.content,'');
 const dl=await fetch(`${base}/attachments/${att.body.id}`,{headers:{Authorization:'Bearer '+tD}});assert.equal(dl.status,200);assert.equal(await dl.text(),pdf.data);assert.match(dl.headers.get('content-disposition'),/estudio\.pdf/);
 assert.equal((await fetch(`${base}/attachments/${att.body.id}`,{headers:{Authorization:'Bearer '+tA}})).status,404);
 for(const prefix of ['internal-chat','%69nternal-chat','.internal-chat','%2einternal-chat'])assert.equal((await fetch(base.replace('/api/internal-chat','')+'/uploads/'+prefix+'/'+att.body.attachmentPath)).status,404,prefix);
 assert.equal((await send(tS,{recipientId:'nadie'},pdf)).status,404);assert.equal(fs.readdirSync(path.join(uploadDir,'.internal-chat')).length,1);
 assert.equal((await call(tD,'GET','/conversations')).body.find(c=>c.user.id===sec.id).lastMessage.attachmentName,'estudio.pdf');
 // Comunicados: solo SECRETARY y ADMIN publican; todos reciben.
 assert.equal((await call(tD,'POST','/announcements',{content:'No'})).status,403);
 assert.equal((await call(tS,'POST','/announcements',{content:'Mañana abrimos 08:30'})).status,201);
 assert.equal((await call(tA,'POST','/announcements',{content:'Reunión viernes'})).status,201);
 assert.equal((await call(tD,'GET','/unread')).body.announcements,2);
 assert.equal((await call(tS,'GET','/unread')).body.announcements,1);
 const ann=(await call(tD,'GET','/announcements')).body;assert.equal(ann.announcements.length,2);assert.equal(ann.canPublish,false);assert(ann.announcements.every(a=>!a.read));
 assert.equal((await call(tS,'GET','/announcements')).body.canPublish,true);
 assert.equal((await call(tD,'POST','/announcements/read')).body.updated,2);
 assert.equal((await call(tD,'POST','/announcements/read')).body.updated,0);
 assert.equal((await call(tD,'GET','/unread')).body.announcements,0);
 }finally{if(server)await new Promise(r=>server.close(r));if(prisma)await prisma.$disconnect();if(pool)await pool.end();if(created)await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);await admin.end();fs.rmSync(uploadDir,{recursive:true,force:true});}
});
