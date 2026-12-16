const http=require('http'),fs=require('fs'),path=require('path');
const FILE=path.join(process.env.DATA_DIR||__dirname,'data.json'),PASS=process.env.APP_PASSWORD;
let db={v:0,data:null};
if(fs.existsSync(FILE))db=JSON.parse(fs.readFileSync(FILE,'utf8'));
const send=(res,code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(body)};
http.createServer((req,res)=>{
  if(req.method==='GET'&&req.url.split('?')[0]==='/')return send(res,200,fs.readFileSync(path.join(__dirname,'public/landing.html')),'text/html');
  if(req.method==='GET'&&req.url.split('?')[0]==='/gram')return send(res,200,fs.readFileSync(path.join(__dirname,'public/gram.html')),'text/html');
  {const u=req.url.split('?')[0].replace(/\/$/,'');const pg={'/gram/admin':'gram-admin.html','/gram/ops':'gram-ops.html'}[u];if(req.method==='GET'&&pg)return send(res,200,fs.readFileSync(path.join(__dirname,'public/'+pg)),'text/html');}
  if(PASS&&req.headers.authorization!=='Basic '+Buffer.from('admin:'+PASS).toString('base64')){res.writeHead(401,{'WWW-Authenticate':'Basic'});return res.end()}
  if(req.url==='/api/data'){
    if(req.method==='GET')return send(res,200,JSON.stringify(db));
    if(req.method!=='PUT'||!String(req.headers['content-type']).startsWith('application/json'))return send(res,405,'{}');
    let b='';
    req.on('data',c=>{b+=c;if(b.length>2e6)req.destroy()});
    return req.on('end',()=>{
      try{const j=JSON.parse(b);
        if(j.v!==db.v)return send(res,409,JSON.stringify(db));
        if(!Array.isArray(j.data?.o)||!Array.isArray(j.data?.m))return send(res,400,'{}');
        const next={v:db.v+1,data:j.data};
        fs.writeFileSync(FILE,JSON.stringify(next));db=next;
        send(res,200,JSON.stringify({v:db.v}));
      }catch(e){send(res,400,'{}')}
    });
  }
  send(res,200,fs.readFileSync(path.join(__dirname,'public/index.html')),'text/html');
}).listen(process.env.PORT||3000);
