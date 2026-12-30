/* Lecture des documents, entièrement dans le navigateur.
   Lecteurs.read(file) rend { kind, unit, pages, labels, note }
   pages  : une liste de lignes par page, diapositive, feuille ou partie
   labels : le nom affiché dans la citation (« diapo 3 », « feuille Ventes »...)
   Lecteurs.ocr : reconnaissance de texte (Tesseract), pour les scans et les images */
{
const url=f=>new URL(f,document.baseURI).href;
class Refus extends Error{}

/* ---------- Outils ---------- */
const words=l=>l.join('').trim().length;
// Coupe les paragraphes très longs à la fin d'une phrase, pour surligner juste.
function lines(text){
  const out=[];
  for(const l of text.replace(/\r\n?/g,'\n').split('\n')){
    if(l.length<500){out.push(l+'\n');continue}
    let cur='';
    for(const s of l.match(/.{1,400}?(?:[.!?;:]\s+|$)|.{1,400}(?:\s|$)|.{1,400}/gs)||[]){if(cur&&cur.length+s.length>400){out.push(cur);cur=''}cur+=s}
    out.push(cur+'\n');
  }
  return out;
}
function decode(bytes){
  if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes);
  if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be').decode(bytes);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return new TextDecoder('windows-1252').decode(bytes)}
}
const xml=s=>new DOMParser().parseFromString(s,'application/xml');
const all=(n,name)=>[...n.getElementsByTagName('*')].filter(e=>e.localName===name);
const at=(e,name)=>{for(const a of e?.attributes||[])if(a.localName===name)return a.value;return null};
const kid=(e,name)=>[...e?.children||[]].find(c=>c.localName===name);
const LIMIT=400e6;
async function unzip(buf){
  const v=new DataView(buf),b=new Uint8Array(buf);let e=b.length-22;
  while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw new Error('zip');
  const files=new Map();let p=v.getUint32(e+16,true),total=0;
  for(let n=v.getUint16(e+10,true);n--;){
    const nl=v.getUint16(p+28,true),name=new TextDecoder().decode(b.subarray(p+46,p+46+nl));
    files.set(name,{m:v.getUint16(p+10,true),c:v.getUint32(p+20,true),u:v.getUint32(p+24,true),o:v.getUint32(p+42,true)});
    p+=46+nl+v.getUint16(p+30,true)+v.getUint16(p+32,true);
  }
  const bytes=async name=>{
    const f=files.get(name);if(!f)return null;
    if((total+=f.u)>LIMIT)throw new Refus('est trop volumineux une fois décompressé.');
    const s=f.o+30+v.getUint16(f.o+26,true)+v.getUint16(f.o+28,true),raw=b.subarray(s,s+f.c);
    if(!f.m)return raw;
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
  const text=async name=>{const x=await bytes(name);return x&&decode(x)};
  return{names:[...files.keys()],has:n=>files.has(n),bytes,text,xml:async n=>{const t=await text(n);return t&&xml(t)}};
}
const join=(base,t)=>{if(t[0]==='/')return t.slice(1);const o=base.split('/').slice(0,-1);for(const s of t.split('/'))s==='..'?o.pop():s!=='.'&&o.push(s);return o.join('/')};
async function rels(z,part){
  const i=part.lastIndexOf('/')+1,d=await z.xml(part.slice(0,i)+'_rels/'+part.slice(i)+'.rels'),m=new Map();
  if(d)for(const r of all(d,'Relationship'))if(at(r,'TargetMode')!=='External')m.set(at(r,'Id'),{type:at(r,'Type').split('/').pop(),path:join(part,at(r,'Target'))});
  return m;
}
/* Range des lignes sous leurs titres : chaque partie porte le nom de son titre. */
function sections(){
  const parts=[];let cur=null;
  return{
    title(t){t=t.trim();if(!t)return;if(cur&&!cur.body)cur.text.push(t),cur.label=t;else parts.push(cur={label:t,text:[t],body:false})},
    line(t){if(!t.trim()&&!cur)return;if(!cur)parts.push(cur={label:'',text:[],body:false});cur.text.push(t);if(t.trim())cur.body=true},
    done(){
      const pages=[],labels=[];let n=0;
      for(const p of parts){
        const l=lines(p.text.join('\n'));if(!words(l))continue;
        if(p.label){pages.push(l);labels.push('« '+p.label.replace(/\s+/g,' ')+' »');continue}
        // Sans titre : des parties d'environ une page.
        let a=0;while(a<l.length){let b=a,s=0;while(b<l.length&&s<2500)s+=l[b++].length;if(words(l.slice(a,b))){pages.push(l.slice(a,b));labels.push('partie '+ ++n)}a=b}
      }
      return{kind:'texte',unit:'partie',pages,labels};
    }};
}
/* Une ligne de tableau devient « Colonne : valeur | Colonne : valeur » : chaque passage garde ainsi son contexte. */
const STEP=100;
function table(rows,name,out){
  rows=rows.map((c,i)=>({n:i+1,c:Array.from(c,x=>String(x??'').replace(/\s+/g,' ').trim())})).filter(r=>r.c.some(Boolean));
  if(!rows.length)return;
  const full=r=>r.c.filter(Boolean).length,wide=rows.slice(0,50).reduce((m,r)=>Math.max(m,full(r)),0);
  const h=rows.slice(0,10).findIndex(r=>full(r)>1&&full(r)>=wide*.7),head=h>=0&&rows.length>h+1&&rows[h].c.every(x=>!/^[-+]?[\d\s.,%€$]+$/.test(x)||!x)?rows[h].c:null;
  const text=(r,i)=>head&&i>h?r.c.map((x,k)=>x&&(head[k]?head[k]+' : '+x:x)).filter(Boolean).join(' | '):r.c.filter(Boolean).join(' | ');
  for(let a=0;a<rows.length;a+=STEP){
    const part=rows.slice(a,a+STEP);
    out.pages.push(part.flatMap((r,i)=>lines(text(r,a+i))));
    out.labels.push([name,rows.length>STEP?`lignes ${part[0].n} à ${part.at(-1).n}`:''].filter(Boolean).join(', ')||'tableau');
    if(rows.length>STEP)out.unit='partie';
  }
}
const newTable=()=>({kind:'tableau',unit:'feuille',pages:[],labels:[]});

/* ---------- Word ---------- */
async function docx(z){
  const main=[...(await rels(z,'')).values()].find(r=>r.type==='officeDocument')?.path||'word/document.xml';
  const d=await z.xml(main),st=await z.xml(join(main,'styles.xml')),heads=new Set(),s=sections();
  if(st)for(const e of all(st,'style'))if(/^(heading \d|title)$/i.test(at(kid(e,'name'),'val')||''))heads.add(at(e,'styleId'));
  const txt=n=>{let t='';for(const c of n.children){const k=c.localName;
    if(k==='t')t+=c.textContent;else if(k==='tab')t+='\t';else if(k==='br'||k==='cr')t+='\n';else if(k==='noBreakHyphen')t+='-';
    else if(k==='p'&&t)t+='\n'+txt(c);else if(!['del','moveFrom','Fallback','pPr','rPr','instrText'].includes(k))t+=txt(c)}return t};
  const walk=n=>{for(const c of n.children){
    if(c.localName==='p'){const t=txt(c);heads.has(at(kid(kid(c,'pPr'),'pStyle'),'val'))?s.title(t):s.line(t)}
    else if(c.localName==='tbl')for(const r of [...c.children].filter(x=>x.localName==='tr'))s.line([...r.children].filter(x=>x.localName==='tc').map(x=>txt(x).replace(/\s+/g,' ').trim()).filter(Boolean).join(' | '));
    else if(['sdt','sdtContent','ins','customXml','smartTag'].includes(c.localName))walk(c)}};
  walk(kid(d.documentElement,'body'));
  for(const[f,t]of[['footnotes.xml','Notes de bas de page'],['endnotes.xml','Notes de fin']]){
    const n=await z.xml(join(main,f)),l=n?[...n.documentElement.children].map(x=>txt(x).trim()).filter(Boolean):[];
    if(l.length){s.title(t);l.forEach(x=>s.line(x))}
  }
  const r=s.done();
  if(r.pages.reduce((a,p)=>a+words(p),0)<15)return pictures(z,z.names.filter(n=>/\/media\/.*\.(png|jpe?g|webp|gif|bmp)$/i.test(n)));
  return r;
}
/* Un document fait seulement d'images : on lit le texte des images. */
async function pictures(z,names){
  const pages=[],labels=[];
  for(const n of names){const l=await ocr.picture(new Blob([await z.bytes(n)]));if(words(l.items)){pages.push(l.items);labels.push('image '+(labels.length+1))}}
  return{kind:'texte',unit:'image',pages,labels};
}

/* ---------- PowerPoint ---------- */
async function pptx(z,say){
  const main='ppt/presentation.xml',d=await z.xml(main),rr=await rels(z,main),pages=[],labels=[];
  const paras=n=>all(n,'p').filter(p=>p.namespaceURI.includes('drawingml')&&!p.closest('Fallback')).map(p=>[...p.children].map(r=>r.localName==='br'?'\n':all(r,'t').map(t=>t.textContent).join('')).join('')).filter(t=>t.trim());
  const text=n=>{const out=[];(function walk(e){for(const c of e.children){
    if(c.localName==='tbl')for(const r of all(c,'tr'))out.push(all(r,'tc').map(x=>paras(x).join(' ')).filter(Boolean).join(' | '));
    else if(c.localName==='txBody')out.push(...paras(c));else if(c.localName!=='Fallback')walk(c)}})(n);return out};
  const ids=all(d,'sldId').map(e=>rr.get([...e.attributes].find(a=>a.prefix==='r'||/relationships$/.test(a.namespaceURI||''))?.value)?.path).filter(Boolean);
  for(const[i,p]of ids.entries()){
    const sl=await z.xml(p),r=[...(await rels(z,p)).values()];let l=sl?text(sl.documentElement):[];
    if(l.join('').trim().length<15){const im=r.filter(x=>x.type==='image'&&/\.(png|jpe?g|webp|gif|bmp)$/i.test(x.path));
      for(const x of im){say?.(`diapositive ${i+1} sur ${ids.length}`);const b=await z.bytes(x.path);if(b)l=l.concat((await ocr.picture(new Blob([b]))).items.map(t=>t.trimEnd()))}}
    const np=r.find(x=>x.type==='notesSlide'),nd=np&&await z.xml(np.path);
    if(nd){const n=all(nd,'sp').filter(e=>all(e,'ph').some(h=>at(h,'type')==='body')).flatMap(text);if(n.length)l.push('Notes de l\'orateur : '+n.join('\n'))}
    pages.push(lines(l.join('\n')));labels.push('diapo '+(i+1));
  }
  return{kind:'texte',unit:'diapositive',pages,labels};
}

/* ---------- Excel ---------- */
const col=r=>{let n=0;for(const c of r.replace(/[^A-Z]/g,''))n=n*26+c.charCodeAt(0)-64;return n-1};
const day=(n,off)=>{const t=new Date(Math.round((n-25569+off)*864e5)),p=x=>String(x).padStart(2,'0'),h=n%1?`${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`:'';return n<1?h:`${p(t.getUTCDate())}/${p(t.getUTCMonth()+1)}/${t.getUTCFullYear()}${h?' '+h:''}`};
async function xlsx(z){
  const main='xl/workbook.xml',d=await z.xml(main),rr=await rels(z,main),out=newTable();
  const flat=e=>all(e,'t').filter(t=>t.parentNode.localName!=='rPh').map(t=>t.textContent).join('');
  const sd=await z.xml('xl/sharedStrings.xml'),shared=sd?[...sd.documentElement.children].filter(e=>e.localName==='si').map(flat):[];
  const st=await z.xml('xl/styles.xml'),fm=new Map(),fmt=[];
  if(st){for(const e of all(st,'numFmt'))fm.set(+at(e,'numFmtId'),at(e,'formatCode')||'');
    for(const e of kid(st.documentElement,'cellXfs')?.children||[]){const id=+at(e,'numFmtId'),c=(fm.get(id)||'').replace(/"[^"]*"|\[[^\]]*\]|\\./g,'');fmt.push((id>=14&&id<=22)||(id>=45&&id<=47)||/[ymdh]/i.test(c)?'d':id===9||id===10||c.includes('%')?'%':'')}}
  const off=/^(1|true)$/.test(at(all(d,'workbookPr')[0],'date1904')||'')?1462:0;
  for(const s of all(d,'sheet')){
    const p=rr.get([...s.attributes].find(a=>/relationships$/.test(a.namespaceURI||''))?.value)?.path,sh=p&&await z.xml(p),rows=[];if(!sh)continue;
    for(const r of all(sh,'row')){const row=[];let k=-1;
      for(const c of r.children){if(c.localName!=='c')continue;const ref=at(c,'r');k=ref?col(ref):k+1;
        const t=at(c,'t'),v=kid(c,'v')?.textContent;let x=v??'';
        if(t==='s')x=shared[+v]??'';else if(t==='inlineStr')x=flat(c);else if(t==='b')x=v==='1'?'vrai':'faux';
        else if(x!==''&&t!=='str'&&t!=='e'&&!isNaN(x)){const f=fmt[+at(c,'s')];x=f==='d'?day(+x,off):f==='%'?+(+x*100).toPrecision(12)+' %':String(+(+x).toPrecision(12))}
        row[k]=x}
      rows[(+at(r,'r')||rows.length+1)-1]=row}
    table(Array.from(rows,r=>r||[]),'feuille '+at(s,'name'),out);
  }
  return out;
}
function csv(text,tab){
  const first=text.split('\n',5).join('\n'),sep=tab?'\t':[';','\t',',','|'].map(s=>[s,first.split(s).length]).sort((a,b)=>b[1]-a[1])[0][0],rows=[[]];let cell='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c!=='"')cell+=c;else if(text[i+1]==='"')cell+='"',i++;else q=false}
    else if(c==='"'&&!cell)q=true;else if(c===sep){rows.at(-1).push(cell);cell=''}
    else if(c==='\n'){rows.at(-1).push(cell);cell='';rows.push([])}else if(c!=='\r')cell+=c}
  rows.at(-1).push(cell);const out=newTable();out.unit='tableau';table(rows,'',out);return out;
}

/* ---------- LibreOffice / OpenDocument ---------- */
async function odf(z,type){
  const d=await z.xml('content.xml'),root=all(d,'body')[0]?.firstElementChild;if(!root)throw new Error('odf');
  const txt=n=>{let t='';for(const c of n.childNodes){if(c.nodeType===3)t+=c.data;else if(c.nodeType===1){const k=c.localName;
    if(k==='s')t+=' '.repeat(Math.min(50,+at(c,'c')||1));else if(k==='tab')t+='\t';else if(k==='line-break')t+='\n';else if(!['annotation','tracked-changes'].includes(k))t+=txt(c)+(k==='p'?'\n':'')}}return t};
  const cells=r=>{const o=[];for(const c of r.children){if(!/table-cell$/.test(c.localName))continue;const n=+at(c,'number-columns-repeated')||1,t=txt(c).trim();if(!t&&n>100)break;for(let i=0;i<Math.min(n,100);i++)o.push(t)}return o};
  if(type==='ods'){const out=newTable();for(const t of all(root,'table')){const rows=[];for(const r of all(t,'table-row')){const n=+at(r,'number-rows-repeated')||1,c=cells(r);for(let i=0;i<(c.some(Boolean)?Math.min(n,1000):Math.min(n,1));i++)rows.push(c)}table(rows,'feuille '+at(t,'name'),out)}return out}
  if(type==='odp'){const pages=[];for(const p of all(root,'page')){let l=[];(function walk(e){for(const c of e.children){if(c.localName==='table-row')l.push(cells(c).join(' | '));else if(c.localName==='p'||c.localName==='h')l.push(txt(c));else if(c.localName==='notes'){const n=all(c,'p').map(txt).join('\n').trim();if(n)l.push('Notes de l\'orateur : '+n)}else walk(c)}})(p);
    l=l.filter(t=>t.replace(/\n?<number>\s*$/,'').trim()).map(t=>t.replace(/\n?<number>\s*$/,''));
    if(l.join('').trim().length<15)for(const im of all(p,'image')){const h=at(im,'href'),b=/\.(png|jpe?g|webp|gif|bmp)$/i.test(h||'')&&await z.bytes(h);if(b)l.push(...(await ocr.picture(new Blob([b]))).items.map(t=>t.trimEnd()))}
    pages.push(lines(l.join('\n')))}
    return{kind:'texte',unit:'diapositive',pages,labels:pages.map((_,i)=>'diapo '+(i+1))}}
  const s=sections();(function walk(e){for(const c of e.children){const k=c.localName;if(k==='h')s.title(txt(c));else if(k==='p')s.line(txt(c));else if(k==='table-row')s.line(cells(c).filter(Boolean).join(' | '));else if(k!=='tracked-changes')walk(c)}})(root);
  return s.done();
}

/* ---------- Pages web, livres EPUB, RTF, texte ---------- */
function htmlInto(doc,s){
  for(const e of doc.querySelectorAll('script,style,noscript,template,svg,head'))e.remove();
  let buf='';const flush=()=>{for(const l of buf.split('\n'))s.line(l.replace(/\s+/g,' ').trim());buf=''};
  (function walk(n){for(const c of n.childNodes){
    if(c.nodeType===3||c.nodeType===4){buf+=c.data.replace(/\s+/g,' ');continue}if(c.nodeType!==1)continue;const k=c.localName;
    if(/^h[1-4]$/.test(k)){flush();s.title(c.textContent.replace(/\s+/g,' '))}
    else if(k==='br')buf+='\n';
    else if(k==='pre'){flush();c.textContent.split('\n').forEach(l=>s.line(l))}
    else if(k==='tr'){flush();s.line([...c.children].map(x=>x.textContent.replace(/\s+/g,' ').trim()).filter(Boolean).join(' | '))}
    else if(/^(p|div|li|ul|ol|table|section|article|blockquote|dt|dd|figcaption|header|footer|main|aside|nav|hr)$/.test(k)){flush();walk(c);flush()}
    else walk(c)}})(doc.body||doc.documentElement);flush();
}
const html=t=>{const s=sections();htmlInto(new DOMParser().parseFromString(t,'text/html'),s);return s.done()};
async function epub(z){
  const o=at(all(await z.xml('META-INF/container.xml'),'rootfile')[0],'full-path'),d=await z.xml(o),items=new Map(all(d,'item').map(e=>[at(e,'id'),at(e,'href')])),s=sections();
  if(z.has('META-INF/encryption.xml')&&z.has('META-INF/rights.xml'))throw new Refus('est protégé contre la copie.');
  for(const r of all(d,'itemref')){const h=items.get(at(r,'idref'));const t=h&&await z.text(join(o,decodeURIComponent(h)));if(t)htmlInto(new DOMParser().parseFromString(t,'text/html'),s)}
  return s.done();
}
function rtf(t){
  let out='',i=0,skip=0,uc=1;const stack=[],cp=new TextDecoder('windows-1252');
  const SKIP=/^(fonttbl|colortbl|stylesheet|info|pict|object|themedata|colorschememapping|latentstyles|datastore|generator|listtable|listoverridetable|rsidtbl|header[lrf]?|footer[lrf]?|xmlnstbl|fldinst)$/;
  while(i<t.length){const c=t[i];
    if(c==='{'){stack.push([skip,uc]);i++}
    else if(c==='}'){[skip,uc]=stack.pop()||[0,1];i++}
    else if(c==='\\'){let m;
      if(t[i+1]==="'"){if(!skip)out+=cp.decode(new Uint8Array([parseInt(t.substr(i+2,2),16)||32]));i+=4}
      else if(t[i+1]==='*'){skip=1;i+=2}
      else if(m=/^\\([a-z]+)(-?\d+)? ?/i.exec(t.slice(i,i+60))){i+=m[0].length;const w=m[1];
        if(SKIP.test(w))skip=1;
        else if(w==='uc')uc=+m[2];
        else if(w==='bin')i+=+m[2]||0;
        else if(w==='u'){if(!skip)out+=String.fromCharCode((+m[2]+65536)%65536);for(let n=uc;n--&&t[i]&&!'{}'.includes(t[i]);)i+=t[i]==='\\'&&t[i+1]==="'"?4:1}
        else if(!skip)out+={par:'\n',line:'\n',row:'\n',sect:'\n',page:'\n',tab:'\t',cell:' | ',emdash:'—',endash:'–',lquote:'‘',rquote:'’',ldblquote:'“',rdblquote:'”',bullet:'•'}[w]||''}
      else{if(!skip)out+=t[i+1]==='~'?' ':/[\\{}]/.test(t[i+1])?t[i+1]:t[i+1]==='\n'?'\n':'';i+=2}}
    else{if(!skip&&c!=='\n'&&c!=='\r')out+=c;i++}}
  return plain(out);
}
function plain(t,mk){
  const s=sections();let code=false;
  for(const l of t.replace(/\r\n?/g,'\n').split('\n')){if(/^\s*(```|~~~)/.test(l))code=!code;const m=mk&&!code&&/^#{1,4}\s+(.+?)\s*#*$/.exec(l);m?s.title(m[1]):s.line(l)}
  return s.done();
}

/* ---------- Reconnaissance de texte ---------- */
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:Math.round(w),height:Math.round(h)});
const turned=(cv,r)=>{if(!r)return cv;const o=r%180?canvas(cv.height,cv.width):canvas(cv.width,cv.height),g=o.getContext('2d');g.translate(o.width/2,o.height/2);g.rotate(r*Math.PI/180);g.drawImage(cv,-cv.width/2,-cv.height/2);return o};
const back=([x,y,w,h],r)=>r===90?[y,1-x-w,h,w]:r===180?[1-x-w,1-y-h,w,h]:r===270?[1-y-h,x,h,w]:[x,y,w,h];
const ocr={
  MAX:3400,workers:null,last:0,
  start(n){return this.workers??=(async()=>{
    if(!window.Tesseract)await new Promise((ok,no)=>document.head.append(Object.assign(document.createElement('script'),{src:url('tesseract.min.js'),onload:ok,onerror:no})));
    const langs=await Promise.all(['fra','eng'].map(async code=>{const r=await fetch(url(code+'.json'));if(!r.ok)throw new Error(code);return{code,data:Uint8Array.from(atob((await r.json()).base64),c=>c.charCodeAt(0))}}));
    return Promise.all(Array.from({length:n},()=>new Promise((ok,no)=>window.Tesseract.createWorker(langs,1,{workerPath:url('tesseract.worker.min.js'),corePath:url('tesseract-core.wasm.js'),workerBlobURL:false,cacheMethod:'none',errorHandler:no}).then(ok,no))));
  })().catch(e=>{this.workers=null;console.error('OCR',e);throw new Refus('demande la reconnaissance de texte, qui n\'a pas pu démarrer. Recharge la page et réessaie.')})},
  // Plusieurs pages à la fois si l'ordinateur le permet.
  count:()=>Math.max(1,Math.min(3,Math.floor((navigator.hardwareConcurrency||2)/3))),
  async stop(){const w=this.workers;this.workers=null;if(w)for(const x of await w.catch(()=>[]))x.terminate()},
  async once(w,cv){
    const{data}=await w.recognize(cv,{},{blocks:true,text:false}),items=[],boxes=[];let good=0,seen=0;
    for(const b of data.blocks||[])for(const p of b.paragraphs)for(const l of p.lines){
      const k=l.words.filter(x=>x.confidence>=30&&x.text.trim()),t=k.map(x=>x.text).join(' ');seen+=l.words.length;
      if(!/[\p{L}\p{N}]/u.test(t)||k.reduce((s,x)=>s+x.confidence,0)/k.length<45)continue;
      good+=k.filter(x=>x.confidence>=70).reduce((s,x)=>s+(x.text.match(/[\p{L}\p{N}]/gu)||[]).length,0);
      const x0=Math.min(...k.map(x=>x.bbox.x0)),y0=Math.min(...k.map(x=>x.bbox.y0)),x1=Math.max(...k.map(x=>x.bbox.x1)),y1=Math.max(...k.map(x=>x.bbox.y1));
      items.push(t+'\n');boxes.push([x0/cv.width,y0/cv.height,(x1-x0)/cv.width,(y1-y0)/cv.height]);
    }
    return{items,boxes,good,seen};
  },
  // Une page photographiée de travers donne presque rien : on essaie alors les autres sens.
  async canvas(w,cv){
    let best=null;
    for(const r of[this.last,...[0,90,270,180].filter(x=>x!==this.last)]){
      const o=await this.once(w,turned(cv,r));o.r=r;
      if(!best||o.good>best.good*1.5)best=o;
      if(o.good>=o.seen*2||o.seen<4)break;
    }
    if(best.good>40)this.last=best.r;
    return{items:best.items,boxes:best.boxes.map(b=>back(b,best.r).map(n=>+n.toFixed(4)))};
  },
  async picture(blob){
    let im;try{im=await createImageBitmap(blob)}catch{throw new Refus('est une image que ce navigateur ne sait pas ouvrir. Convertis-la en JPEG ou en PNG.')}
    const big=Math.max(im.width,im.height),k=Math.min(big<1700?2:1,this.MAX/big),cv=canvas(im.width*k,im.height*k),g=cv.getContext('2d');
    g.fillStyle='#fff';g.fillRect(0,0,cv.width,cv.height);g.drawImage(im,0,0,cv.width,cv.height);im.close();
    this.last=0;return this.canvas((await this.start(this.count()))[0],cv);
  },
  /* todo : numéros des pages à lire ; done(p,résultat) après chaque page ; ctl.off arrête. */
  async pdf(pdf,todo,done,ctl){
    const ws=await this.start(this.count()),queue=[...todo];this.last=0;
    await Promise.all(ws.map(async w=>{while(queue.length&&!ctl.off){
      const p=queue.shift(),pg=await pdf.getPage(p),v=pg.getViewport({scale:1}),vp=pg.getViewport({scale:Math.min(300/72,this.MAX/Math.max(v.width,v.height))}),cv=canvas(vp.width,vp.height);
      // « print » : le rendu continue même si l'onglet passe en arrière-plan.
      await pg.render({canvasContext:cv.getContext('2d'),viewport:vp,intent:'print'}).promise;pg.cleanup();
      const r=await this.canvas(w,cv);cv.width=0;done(p,r)}}));
  }
};

/* ---------- Choisir le bon lecteur, d'après le contenu puis l'extension ---------- */
async function read(file,say){
  const buf=await file.arrayBuffer(),b=new Uint8Array(buf),ext=(/\.([^.]+)$/.exec(file.name)?.[1]||'').toLowerCase(),sig=String.fromCharCode(...b.subarray(0,16));
  if(!b.length)throw new Refus('est vide.');
  if(sig.startsWith('%PDF')||ext==='pdf')return{kind:'pdf',buf};
  if(sig.startsWith('\xD0\xCF\x11\xE0'))throw new Refus('est dans un ancien format Office (.doc, .xls, .ppt) ou protégé par un mot de passe. Enregistre-le en .docx, .xlsx, .pptx ou PDF, sans mot de passe.');
  if(sig.startsWith('PK')){
    const z=await unzip(buf),mime=z.has('mimetype')?(await z.text('mimetype')).trim():'';
    if(z.has('ppt/presentation.xml'))return pptx(z,say);
    if(z.has('xl/workbook.xml'))return xlsx(z);
    if(z.names.some(n=>/^word\/document\d*\.xml$/.test(n)))return docx(z);
    if(mime.includes('epub'))return epub(z);
    if(mime.includes('opendocument'))return odf(z,mime.includes('spreadsheet')?'ods':mime.includes('presentation')?'odp':'odt');
    throw new Refus(/^(pages|key|numbers)$/.test(ext)?'est un fichier Apple. Exporte-le en PDF pour que je puisse le lire.':'est une archive ou un format que je ne lis pas. Ajoute directement les documents qu\'elle contient.');
  }
  if(sig.startsWith('{\\rtf'))return rtf(new TextDecoder('windows-1252').decode(b));
  if(/^image\/(?!svg)/.test(file.type)||/^(png|jpe?g|webp|gif|bmp|avif|heic|heif|tiff?)$/.test(ext)){
    say?.('');const r=await ocr.picture(file);return{kind:'image',unit:'image',pages:[r.items],labels:['image'],boxes:{0:r.boxes},buf,type:file.type}}
  const utf16=(b[0]===255&&b[1]===254)||(b[0]===254&&b[1]===255);
  if(!utf16&&b.subarray(0,8000).includes(0))throw new Refus('est dans un format que je ne lis pas. Exporte-le en PDF, et je pourrai le lire.');
  const t=decode(b).replace(/^\uFEFF/,'');
  if(/^(csv|tsv|tab)$/.test(ext))return csv(t,ext!=='csv');
  if(/^x?html?$/.test(ext)||/^\s*<(!doctype html|html)/i.test(t))return html(t);
  return plain(t,/^(md|markdown|mdx|qmd|rmd)$/.test(ext));
}
window.Lecteurs={read,ocr,words,Refus};
}
