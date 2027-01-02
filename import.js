/* 用券商庫存截圖新增持股。圖片只在這台裝置上辨識，不會上傳。
   1. Tesseract（固定版本，第一次使用才從 jsDelivr 下載，之後由瀏覽器快取）讀出文字和位置
   2. 用全市場代號、股名找出每一檔，再從附近的數字挑股數與成本：(現價 − 成本) × 股數 要和損益、報酬率、市值對得上
   3. 使用者核對後才加入，走 buy() */
const OCR={v:'5.1.1',cdn:'https://cdn.jsdelivr.net/npm/',hash:'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',lib:null,worker:null,say:null};
function ocrLib(){
  return OCR.lib=OCR.lib||new Promise((ok,no)=>{const s=document.createElement('script');s.src=OCR.cdn+'tesseract.js@'+OCR.v+'/dist/tesseract.min.js';if(OCR.hash){s.integrity=OCR.hash;s.crossOrigin='anonymous'}s.onload=ok;s.onerror=()=>{OCR.lib=null;s.remove();no(new Error('lib'))};document.head.append(s)});
}
async function ocrWorker(){
  await ocrLib();
  return OCR.worker=OCR.worker||await Tesseract.createWorker('chi_tra',1,{workerPath:OCR.cdn+'tesseract.js@'+OCR.v+'/dist/worker.min.js',corePath:OCR.cdn+'tesseract.js-core@'+OCR.v,langPath:OCR.cdn+'@tesseract.js-data/chi_tra@1.0.0/4.0.0_best_int',logger:m=>OCR.say?.(m)});
}
/* 轉成白底黑字：深色畫面取最亮的色版再反轉，紅綠字才不會變淡 */
async function inkOf(file,wide=1500){
  const img=await createImageBitmap(file),k=Math.min(2.5,Math.max(1,wide/img.width),Math.sqrt(12e6/(img.width*img.height))),c=document.createElement('canvas');
  c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(img,0,0,c.width,c.height);img.close();
  const d=x.getImageData(0,0,c.width,c.height),a=d.data;let sum=0,n=0;for(let i=0;i<a.length;i+=404){sum+=a[i]+a[i+1]+a[i+2];n+=3}
  const dark=sum/n<120;for(let i=0;i<a.length;i+=4){const v=dark?255-Math.max(a[i],a[i+1],a[i+2]):Math.min(a[i],a[i+1],a[i+2]);a[i]=a[i+1]=a[i+2]=v}
  noLines(a,c.width,c.height);x.putImageData(d,0,0);return c;
}
/* 擦掉表格格線：又長又細的深色線。不擦的話會被讀成「|」，把相鄰欄位黏在一起 */
function noLines(a,W,H){
  const ink=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&a[(y*W+x)*4]<175,del=[];
  const scan=(N,M,at,min)=>{for(let i=0;i<N;i++)for(let j=0,s=-1;j<=M;j++){
    if(j<M&&at(i,j)){if(s<0)s=j}else if(s>=0){
      if(j-s>=min){let thin=0;for(let k=1;k<10;k++){const p=s+Math.floor((j-s)*k/10);if(!at(i-7,p)&&!at(i+7,p))thin++}if(thin>5)del.push([i,s,j,N===W])}s=-1}}};
  scan(W,H,(x,y)=>ink(x,y),Math.max(60,W*.045));scan(H,W,(y,x)=>ink(x,y),W*.12);
  for(const [i,s,e,v] of del)for(let j=s;j<e;j++)for(let k=-2;k<=2;k++){const x=v?i+k:j,y=v?j:i+k;if(x>=0&&y>=0&&x<W&&y<H){const o=(y*W+x)*4;a[o]=a[o+1]=a[o+2]=255}}
}
/* parse 把文字變成一筆一筆，merge 合併不同讀法的結果：庫存截圖用 holdingsIn，成交截圖用 trades.js 的 tradesIn */
async function readShot(file,read=holdingsIn,merge=pick,prep){
  /* prep 準備核對要用的資料（成交日當天的最高最低價），準備好再讀一次 */
  let need=0;const parse=async ws=>{let r=read(ws);if(prep){await prep(r);r=read(ws)}need=need||r.need||0;return r};
  /* 全部對得上、筆數夠、日期和投資成本沒有「只有幾筆讀到」，才算讀完 */
  const some=(l,k)=>l.some(x=>x[k])&&!l.every(x=>x[k]),done=l=>l.length>0&&l.every(x=>x.ok)&&l.length>=need&&!some(l,'date')&&!some(l,'exact');
  const end=l=>{if(some(l,'exact'))l.forEach(x=>{if(x.exact===false)x.ok=false});l.need=need;return l};
  let c=await inkOf(file),k=1;const w=await ocrWorker(),W=c.width;await w.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
  const get=async()=>wordsOf((await w.recognize(c,{},{blocks:true,text:false})).data),one=await get(),first=await parse(one);
  if(done(first))return end(first);
  /* 有對不上的再用另一種排版模式讀一次，只補第一次漏掉的字 */
  await w.setParameters({tessedit_pageseg_mode:'6'});
  const all=await get(),two=all.filter(b=>/[\d\u4e00-\u9fff]/.test(b.t)&&!one.some(a=>Math.min(a.x1,b.x1)>Math.max(a.x0,b.x0)&&Math.min(a.y1,b.y1)>Math.max(a.y0,b.y0))),second=await parse([...one,...two]);OCR.words=[...one,...two];
  let out=merge(merge(first,second),await parse(all));if(done(out))return end(out);
  /* 還是對不上就放大再讀。座標換回同一個比例才能和前面合併 */
  c=await inkOf(file,2300);k=c.width/W;if(k<1.1)return end(out);
  for(const m of ['6','11']){await w.setParameters({tessedit_pageseg_mode:m});out=merge(out,await parse((await get()).map(b=>({t:b.t,x0:b.x0/k,x1:b.x1/k,y0:b.y0/k,y1:b.y1/k}))));if(done(out))break}
  return end(out);
}
/* 沒有交易日期的庫存表，同一檔同類型只會有一列；有日期的才可能一檔多筆 */
const once=l=>l.filter((x,i)=>x.date||!l.some((o,j)=>j!==i&&!o.date&&o.code===x.code&&(o.kid===x.kid||!o.qty||!x.qty)&&(o.score>x.score||o.score===x.score&&j<i)));
const pick=(a,b)=>{
  const out=[...a];
  for(const y of b){const i=out.findIndex(x=>x.code===y.code&&Math.abs(x.y-y.y)<x.h*(x.date||y.date?.9:3.5));if(i<0){if(!out.some(x=>Math.abs(x.y-y.y)<x.h*.9))out.push(y)}else{const x=out[i],best=y.ok>x.ok||y.ok===x.ok&&y.score>x.score?y:x;out[i]={...best,date:x.date||y.date,kid:x.kid==='margin'||y.kid==='margin'?'margin':'cash'}}}
  return once(out).filter(x=>x.qty||x.date||!out.some(o=>o!==x&&(o.date||o.code===x.code&&o.qty))).sort((p,q)=>p.y-q.y);
};
const wordsOf=data=>(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words.map(w=>({t:w.text.normalize('NFKC').trim(),x0:w.bbox.x0,x1:w.bbox.x1,y0:w.bbox.y0,y1:w.bbox.y1}))))).filter(w=>w.t);
/* 依高度排成一行一行，相鄰的中文字併成一段 */
function rowsOf(words){
  const rows=[];
  for(const w of [...words].sort((a,b)=>a.y0+a.y1-b.y0-b.y1)){
    const m=(w.y0+w.y1)/2,h=w.y1-w.y0,r=rows.find(r=>Math.abs(r.m-m)<Math.max(r.h,h)*.5);
    if(r){r.w.push(w);r.m=r.w.reduce((a,b)=>a+(b.y0+b.y1)/2,0)/r.w.length;r.h=Math.max(r.h,Math.min(h,r.h*1.5))}else rows.push({w:[w],m,h});
  }
  rows.sort((a,b)=>a.m-b.m).forEach(r=>{
    r.w.sort((a,b)=>a.x0-b.x0);const s=[];
    for(const w of r.w){const p=s[s.length-1],gap=p?w.x0-p.x1:0;if(p&&gap<r.h*.55){p.t+=w.t;p.x1=w.x1;p.y0=Math.min(p.y0,w.y0);p.y1=Math.max(p.y1,w.y1)}else s.push({...w})}
    r.s=s;
  });
  return rows;
}
const LOOK={};
/* 交易日期：西元或民國年 */
const DATE=/(20\d\d|1[0-3]\d)[\/.\-](\d{1,2})[\/.\-](\d{1,2})/;
/* 少讀一條斜線：2026/1027、202610/27 */
const slash=t=>t.replace(/(20\d\d)\/(0[1-9]|1[0-2])([0-3]\d)(?!\d)/g,'$1/$2/$3').replace(/(?<!\d)(20\d\d)(0[1-9]|1[0-2])\/([0-3]\d)(?!\d)/g,'$1/$2/$3');
function dateIn(t){const m=slash(t).match(DATE);if(!m)return '';const y=+m[1]<1000?+m[1]+1911:+m[1],d=y+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');return d<=today()&&+m[2]>0&&+m[2]<13&&!isNaN(new Date(d))?d:''}
const noDate=t=>slash(t).replace(new RegExp(DATE.source,'g'),' ').replace(/\d{1,2}:\d\d(:\d\d)?/g,' ');
const plain=s=>s.toUpperCase().replace(/[^0-9A-Z\u4e00-\u9fff]/g,'').replace(/臺/g,'台');
function near1(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])d++;return d<=(a.length>5?2:1)}
/* 一段文字裡的股票：先看代號，再看股名，最後容許認錯一個字 */
/* 「碁」幾乎每次都被讀成別的字：啟碁、宏碁 */
const rare=t=>t.replace(/啓/g,'啟').replace(/([啟宏])[甚其苦革磊巷基棋綦暮碧暴惹若](?!電|亞|盛|泰)/g,'$1碁');
function stockIn(text){
  text=rare(noDate(text));
  if(LOOK.ver!==PX.ver){LOOK.ver=PX.ver;LOOK.n=Object.entries(PX.names).map(([c,n])=>[c,plain(n)]).filter(x=>x[1].length>1).sort((a,b)=>b[1].length-a[1].length)}
  const s=plain(text),code=text.toUpperCase().match(/(?<![\d.,\/])(00\d{2,4}[A-Z]?|[1-9]\d{3})(?![\d.,%])/g)?.find(c=>PX.names[c]),name=LOOK.n.find(([,n])=>s.includes(n));
  if(name&&code&&name[0]!==code)return s.includes(plain(PX.names[code]))?{code,sure:2,name:1}:{code:name[0],sure:1,name:1};
  if(name)return {code:name[0],sure:code?2:1,name:1};
  const han=(s.match(/[\u4e00-\u9fff].*/)||[''])[0];
  if(code)return {code,sure:han&&near1(plain(PX.names[code]),han.slice(0,plain(PX.names[code]).length))?2:0};
  if(han.length>2){const f=LOOK.n.filter(([,n])=>n.length>2&&near1(n,han.slice(0,n.length)));if(f.length===1)return {code:f[0][0],sure:0}}
  return null;
}
/* 7 常被讀成「7/」，＋讀成「十」 */
const tidy=t=>t.replace(/[，]/g,',').replace(/[−–—]/g,'-').replace(/(?<=\d)!(?=\d)/g,'.').replace(/十(?=\d)/g,'+').replace(/(?<=[\d,.])[\/\]\[|\\'"`]+(?=[\d,.%]|$)/g,'');
function numsIn(s){
  const out=[],T=tidy(noDate(s.t));
  for(const m of T.matchAll(/([+\-▲▼△▽]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%?)/g)){
    /* 報酬率固定兩位小數，第三位是「%」的殘影 */
    const pct=!!m[4]||!!m[1]&&m[3]?.length===4,v=+((m[2].replace(/,/g,''))+(pct?(m[3]||'').slice(0,3):m[3]||''));if(!Number.isFinite(v))continue;
    const a=m.index/T.length,b=(m.index+m[0].length)/T.length,W=s.x1-s.x0,o={v,sign:!!m[1],dir:!m[1]?0:/[-▼▽]/.test(m[1])?-1:1,pct,dec:!!m[3],x0:s.x0+a*W,x1:s.x0+b*W,y:(s.y0+s.y1)/2};out.push(o);
    if(m[3]&&!m[1]&&/\d\/\.\d/.test(s.t))out.push({...o,v:+(m[2].replace(/,/g,'')+'7'+m[3])}); /* 677.16 讀成 67/.16，兩種都試 */
    if(!pct&&!m[1]&&m[3]?.length===4&&!m[2].includes(','))out.push({...o,v:Math.round(v*1000),dec:false}); /* 4,000 讀成 4.000 */
  }
  return out;
}
const snap=v=>{const t=v<10?.01:v<50?.05:v<100?.1:v<500?.5:v<1000?1:5,a=Math.round(v/t)*t;return +(Math.abs(a/v-1)<.0006?a:v).toFixed(2)};
const QW=/股數|庫存|數量|張數|持有/,CW=/均價|成本|買價/;
/* 在一組數字裡找出 股數 q、成本 c、現價 p，讓損益、報酬率、市值互相對得上 */
function solve(nums,close,lots,heads){
  const ps=nums.filter(n=>!n.pct&&!n.sign&&Math.abs(n.v/close-1)<.25),prices=[...ps,{v:close,ghost:true}],plainN=nums.filter(n=>!n.pct&&!n.sign),close1=(a,b,t)=>Math.abs(a-b)<=t;
  const label=(n,re)=>heads.some(h=>re.test(h.t)&&(Math.abs((h.y0+h.y1)/2-n.y)<(h.y1-h.y0)*.8&&h.x1<=n.x0+5||(h.y1<=n.y&&Math.min(h.x1,n.x1)-Math.max(h.x0,n.x0)>0)));
  let best=null;
  for(const p of prices)for(const Q of plainN){
    if(Q===p||Q.dec||!(Q.v>0))continue;
    for(const mul of lots?[1000,1]:[1,1000]){
      const q=Q.v*mul;if(q>1e8||mul===1000&&Q.v>9999)continue;
      const value=p.v*q,cs=plainN.filter(n=>n!==Q&&n!==p&&n.v>close*.1&&n.v<close*10).map(n=>({n,c:n.v,k:1}));
      plainN.forEach(n=>{const c=n.v/q;if(n!==Q&&n!==p&&n.v>1000&&c>close*.1&&c<close*10&&!close1(n.v,value,value*.0015))cs.push({n,c:Math.round(c*100)/100,k:0})});
      for(const {n,c,k} of cs){
        let s=0,hard=0,kc=0,kq=0;const gain=value-c*q,lo=gain-value*.005-c*q*.002-60,hi=gain+value*.0005+30,tol=hi-lo; /* 損益可能扣或不扣費用稅 */
        for(const x of nums){if(x===Q||x===p||x===n)continue;
          if(x.pct||x.sign&&x.dec&&x.v<1000){const g=(p.v/c-1)*100;if(close1(x.v,Math.abs(g),.9)&&(!x.dir||x.v<.9||x.dir*g>0)){s+=2;hard++;kc=1}}
          else if((x.dir?[x.dir*x.v]:[x.v,-x.v]).some(v=>v>=lo&&v<=hi)&&x.v>tol*.5){const big=x.v>tol*1.4;s+=big?3:1;hard++;if(big)kc=kq=1}
          else if(close1(x.v,value,value*.006)&&x.v>q){s+=2;hard++;kq=1}
          else if(k&&x.v>q&&c*q>3000&&[.6,.5].some(z=>{const own=c*q-Math.floor(c*q*z/1000)*1000;return x.v>=own-2&&x.v<=own+c*q*.0016+25})){s+=2.5;hard++;kc=kq=1} /* 融資自備款 */
          else if(k&&x.v>q&&c*q>3000&&x.v>=c*q-1&&x.v<=c*q*1.0016+22){s+=3;hard+=2;kc=kq=1} /* 含手續費的投資成本 */
          else if(close1(x.v,c*q,c*q*.004)&&k&&x.v>q){s+=1.5;hard++;kc=kq=1}}
        if(!hard)continue;
        if(!p.ghost)s+=1;if(close1(p.v,close,close*.002))s+=.6;if(k)s+=.8;if(label(Q,QW))s+=.6;if(label(n,CW))s+=.6;if(p!==n&&mul===(lots?1000:1))s+=.5;
        if(!best||s>best.s)best={s,proof:kc&&kq&&hard>(k?0:1)+(p.ghost?1:0)?1:0,q,c,p:p.ghost?null:p.v};
      }
    }
  }
  /* 成交價讀壞：用投資成本扣掉手續費再除以股數，取最近的升降單位。成本也讀壞就只用股數和成交價。都要使用者核對 */
  if(!best?.proof){
    const Qs=plainN.filter(n=>!n.dec&&n.v>=1&&n.v<1e7).sort((a,b)=>(b.v%1000===0)-(a.v%1000===0)||label(b,QW)-label(a,QW)),fit=c=>c>close*.4&&c<close*2.5;
    for(const Q of Qs){
      const q=lots&&Q.v<1000?Q.v*1000:Q.v,t=plainN.find(n=>n!==Q&&!n.dec&&n.v>3000&&n.v>q&&fit(n.v/q)),c=plainN.find(n=>n!==Q&&n.dec&&fit(n.v)&&Math.abs(n.v/close-1)>.001);
      if(q%1000)continue;
      if(c&&!(t&&!close1(t.v,c.v*q,c.v*q*.1)&&t.v<c.v*q*.3))return {s:2.2,proof:0,q,c:c.v,p:null};
      if(t){const e=t.v/q/1.001425;return {s:2,proof:0,q,c:snap(e),p:null}}
    }
  }
  /* 股數沒讀到：由損益反推，整張優先。只當參考，一定要使用者核對 */
  if(!best?.proof)for(const p of ps)for(const n of plainN){
    if(n===p||!(n.v>close*.1&&n.v<close*10)||!nums.some(x=>(x.pct||x.sign&&x.dec)&&close1(x.v,Math.abs(p.v/n.v-1)*100,.9)&&(!x.dir||x.dir*(p.v-n.v)>0)))continue;
    const x=nums.find(x=>!x.pct&&!x.dec&&x.dir&&x.v>100&&x.dir*(p.v-n.v)>0);if(!x)continue;
    const each=p.v-n.v-p.v*.0045-n.v*.0014,q=x.dir*x.v/each;if(!(q>0))continue;const k=Math.round(q/1000)*1000;
    return {s:3,proof:0,q:k&&Math.abs(q/k-1)<.04?k:Math.round(q),c:n.v,p:p.v};
  }
  return best;
}
/* 找出每一檔在畫面上佔的那一段。回傳 {list 每一檔, heads 欄位名稱, lots 是否以張計, cut 取得每段的文字}，cut(0) 從股名往下算，cut(1) 以股名置中 */
/* hint：{列的高度: 代號}，股名認不出來時由 trades.js 的 nameHints() 推出來的 */
function bandsIn(words,HW,hint){
  const rows=rowsOf(words),marks=[];
  const han=t=>/[\u4e00-\u9fff]/.test(t);
  rows.forEach((r,i)=>{let skip=-1;r.s.forEach((s,j)=>{
    if(j<=skip)return;
    const next=r.s[j+1],low=rows.slice(i+1,i+3).flatMap(x=>x.s).find(x=>Math.abs(x.x0-s.x0)<(s.y1-s.y0)*.8&&x.y0-s.y1<(s.y1-s.y0)*1.2);
    /* 股名被切成三段以上：往右把連續的中文段接起來再認，接過的段不再單獨認（「統｜一台股增長」會變成統一） */
    const wide=()=>{if(!han(s.t))return null;let t=s.t;for(let k=j+1;k<r.s.length&&k<j+5&&/^[\u4e00-\u9fffA-Z]+$/.test(r.s[k].t);k++){t+=r.s[k].t;const a=k>j+1&&stockIn(t);if(a&&a.name){skip=k;return a}}return null};
    const a=stockIn(s.t)||(next&&!numsIn(next).some(n=>n.dec)?stockIn(s.t+' '+next.t):null)||wide()||(han(s.t)&&low?stockIn(s.t+low.t):null);if(a)marks.push({...a,i,x:s.x0,y0:s.y0,y1:s.y1,m:r.m})})});
  hint?.forEach((code,m)=>{const i=rows.findIndex(r=>r.m===m);if(i>=0&&!marks.some(x=>x.i===i)){const s=rows[i].s[0];marks.push({code,sure:1,name:1,hint:1,i,x:s.x0,y0:s.y0,y1:s.y1,m})}});
  /* 代號和股名分兩行或重複出現時併成一檔；只看最靠左的那一欄 */
  const good=marks.filter(m=>m.sure||marks.some(o=>o!==m&&o.sure&&Math.abs(o.x-m.x)<(m.y1-m.y0)*3)),left=Math.min(...good.map(m=>m.x)),h=(good[0]?.y1-good[0]?.y0)||30,list=[];
  good.filter(m=>m.x-left<h*8).sort((a,b)=>a.m-b.m).forEach(m=>{const p=list[list.length-1];if(p&&p.code===m.code&&(m.m-p.last<h*.6||m.m-p.last<h*4&&!(m.name&&p.name))){p.last=m.m;p.name=p.name||m.name;return}
    if(p&&m.m-p.last<h*2.2&&!m.sure)return;list.push({...m,top:m.m,last:m.m})});
  if(!list.length)return null;
  const allText=rows.map(r=>r.s.map(s=>s.t).join(' ')).join('\n'),lots=/張數|[(（]張|\d張/.test(allText),heads=rows.flatMap(r=>r.s.filter(s=>HW.some(w=>w.test(s.t))));
  const step=list.length>1?Math.min(...list.slice(1).map((m,i)=>m.top-list[i].top)):h*6;
  const cut=mode=>list.map((m,i)=>{
    const nx=list[i+1],pv=list[i-1],a=mode?(pv?(pv.last+m.top)/2:m.top-step/2):m.top-h*.8,b=mode?(nx?(nx.top+m.last)/2:m.last+step/2):(nx?nx.top-h*.8:m.top+Math.max(step,h*5)*1.25);
    const seg=rows.filter(r=>r.m>=a&&r.m<b).flatMap(r=>r.s),own=[m.code.replace(/^0+/,''),...(PX.names[m.code].match(/\d+/g)||[])];
    return {m,seg,text:seg.map(s=>s.t).join(' '),nums:seg.flatMap(numsIn).filter(n=>!(n.x0<m.x+h*7&&own.includes(String(n.v))&&!n.dec))};
  });
  return {rows,list,h,heads,lots,cut};
}
/* 回傳 [{code, kid, qty, cost, ok}]。ok 代表數字互相對得上 */
function holdingsIn(words){
  const B=bandsIn(words,[QW,CW]);if(!B)return [];
  const read=mode=>B.cut(mode).map(({m,seg,text,nums})=>{
    const close=PX.close?.[m.code],r=close?solve(nums,close,B.lots,B.heads):null;
    const date=dateIn(text),kid=/融資|[(（ ]資[)） ]/.test(' '+text+' ')?'margin':'cash',q=r?.q||0;let cost=r?.c||0,cut=false;
    /* 有交易日期的是逐筆成交價，最多兩位小數，多出來的是右邊欄位黏上來的（31.08｜311,242 讀成 31.08311） */
    if(date&&cost&&Math.abs(cost*100-Math.round(cost*100))>1e-6){cost=Math.floor(cost*100)/100;cut=true}
    const v=cost*q,f=x=>Math.floor(x*.001425+1e-6),now=(r?.p||close||0)*q,pl=now-f(now)-Math.floor(now*taxOf(m.code)/100+1e-6)-v-f(v); /* 投資成本讀糊時，現貨改用損益欄驗證 */
    const exact=!!date&&v>3000&&(kid==='cash'&&nums.some(n=>!n.pct&&!n.dec&&n.v>100&&Math.abs(n.v-Math.abs(pl))<=2&&(!n.dir||n.dir*pl>0)))||!!date&&v>3000&&[0,.6,.5].some(z=>nums.some(n=>!n.dec&&!n.sign&&Math.abs(n.v-(v-Math.floor(v*z/1000+1e-9)*1000+Math.max(1,Math.floor(v*.001425))))<=2));
    return {y:m.top,h:B.h,date,code:m.code,kid,short:/融券/.test(text),qty:q,cost,exact,ok:!!r&&r.proof>0&&r.s>=4&&!(cut&&!exact)&&!(kid==='margin'&&q%1000),price:r?.p||null,score:(r?.s||0)+(exact?3:0)};
  });
  const a=read(0),b=read(1),sum=l=>l.reduce((s,x)=>s+x.score,0);const out=once(sum(b)>sum(a)?b:a);
  /* 這張圖應該有幾筆：頁面上的「筆數:6(頁次 1/1)」，或有日期和數字的列數 */
  const lines=B.rows.map(x=>x.s.map(s=>s.t).join(' ')),n=+(lines.join('\n').replace(/ /g,'').match(/[:：](\d{1,2})[(（]頁次1\/1/)||[])[1]||0;
  out.need=n||B.rows.filter((x,i)=>dateIn(lines[i])&&!/\d{1,2}:\d\d/.test(lines[i])&&x.s.flatMap(numsIn).length>3).length;return out;
}

/* ---- 核對畫面 ---- */
/* 策略選單：沿用新增交易的選項，多一個不指定 */
function tagPick(){const n=$('t_tag').cloneNode(true);n.removeAttribute('id');n.prepend(new Option('不指定',''));n.value='';return n}
function shotRow(x,day,plan){
  const d=el('div',null,'edit shot'),g=el('div',null,'grid'),on=el('input'),lab=(s,n)=>{const l=el('label',s);l.append(n);return l},sym=el('input'),kid=el('select'),q=numeric(el('input')),c=numeric(el('input')),dt=el('input'),tag=tagPick(),tip=el('div',null,'mut'),err=el('div',null,'neg'),h=el('label',null,'pickrow');
  on.type='checkbox';dt.type='date';dt.value=x.date||day;dt.max=today();[['cash','現貨'],['margin','融資']].forEach(([v,t])=>kid.add(new Option(t,v)));
  sym.value=x.code?x.code+' '+(PX.names[x.code]||''):'';kid.value=x.kid||'cash';q.value=x.qty?group(x.qty):'';c.value=x.cost?group(x.cost):'';err.setAttribute('role','alert');
  const title=el('b'),state=el('span',null,'chip'),sum=el('div',null,'shotsum'),line=el('span'),edit=el('button','修改','small'),held=()=>positions().find(p=>p.key===keyOf(resolveSym(sym.value))&&kidOf(p)===kid.value);
  let touched=false;
  const show=()=>{
    const p=held(),full=num(q.value)>0&&num(c.value)>0;title.textContent=resolveSym(sym.value)||'新的一檔';
    state.textContent=touched?'已修改':x.short?'融券，不支援':!full?'缺資料，請補上':x.ok?'數字大致相符':'請核對數字';state.classList.toggle('bad',!touched&&!!(!x.ok||!full||x.short));
    line.textContent=(dt.value?md(dt.value)+'　':'')+KN[kid.value]+'　'+(tag.value?tag.value+'　':'')+(full?qtyText(num(q.value),{})+' × '+p4(num(c.value)):'股數或成本沒讀到');
    tip.textContent=p?'持股裡已經有 '+qtyText(p.qty,p)+'、均價 '+p4(p.entry)+'。勾選會再加進去，不是取代。':'';tip.hidden=!p;err.textContent='';
  };
  on.checked=!!(x.qty&&x.cost)&&!x.short&&!held();
  [sym,q,c].forEach(n=>n.addEventListener('input',()=>{touched=true;show()}));kid.onchange=()=>{touched=true;show()};dt.addEventListener('change',show);tag.addEventListener('change',show);
  edit.onclick=()=>{g.hidden=!g.hidden;edit.textContent=g.hidden?'修改':'收合'};g.hidden=!!(x.ok&&x.qty&&x.cost);if(!g.hidden)edit.textContent='收合';sum.append(line,edit);
  h.append(on,title,state);g.append(lab('股票',sym),lab('類型',kid),lab('股數',q),lab('成本均價',c),lab('買進日期',dt));g.append(lab('策略',tag));tag.value=plan;d.append(h,sum,g,tip,err);show();
  return {d,on,err,open(){g.hidden=false;edit.textContent='收合'},setDate(v){dt.value=v;show()},setTag(v){tag.value=v;show()},get:()=>({sym:sym.value,kid:kid.value,qty:num(q.value),price:num(c.value),date:dt.value,tag:tag.value,old:true})};
}
function shotReview(found,lack=[]){
  const box=$('o_out'),days=Object.keys(PX.ix?.days||{}).sort(),day=days[days.length-2]||today(),rows=[],list=el('div'),bar=el('div',null,'row'),ok=el('button','','pri'),more=el('button','自己加一筆'),no=el('button','取消'),msg=el('p',null,'neg'),all=el('input'),al=el('label','全部改成同一個買進日期'),tg=tagPick(),tl=el('label','全部套用的策略'),th=el('p','選「長線布局」的股票不設停損、逢低加碼不警告，帳戶回撤警戒照常。同一檔同類型會一起套用。','mut');msg.setAttribute('role','alert');
  const cash=el('div',null,'warn'),count=()=>{const n=rows.filter(r=>r.on.checked).length;ok.textContent=n?'加入 '+n+' 筆':'請先勾選';ok.disabled=!n;const need=rows.filter(r=>r.on.checked).reduce((a,r)=>{const g=r.get(),v=g.qty*g.price;return a+(g.kid==='margin'?v*(1-S.ratioL/100):v)},0),left=account().cash-need;cash.hidden=!(n&&left<0);cash.textContent='加入後可用現金會變成 '+money(left)+' 元。總本金目前是 '+money(S.capital)+' 元，可能要先到「設定」改成你實際投入的金額，停損價才會算對。'},add=x=>{const r=shotRow(x,all.value||day,tg.value);r.on.onchange=count;r.d.addEventListener('input',count);r.d.addEventListener('change',count);rows.push(r);list.append(r.d);count();return r};
  all.type='date';all.value=day;all.max=today();all.onchange=()=>{if(all.value)rows.forEach(r=>r.setDate(all.value))};al.append(all);tl.append(tg);tg.onchange=()=>rows.forEach(r=>r.setTag(tg.value));
  found.forEach(add);more.onclick=()=>{const r=add({});r.on.checked=true;r.open();count();r.d.querySelector('.grid input').focus()};no.onclick=()=>{box.replaceChildren();$('o_msg').textContent=''};
  ok.onclick=()=>{
    const todo=rows.filter(r=>r.on.checked).sort((a,b)=>a.get().date.localeCompare(b.get().date)),was=new Set(positions().map(p=>p.pid));let bad=0,n=0;
    todo.forEach(r=>{r.err.textContent='';const e=buy(r.get());if(e){r.err.textContent=e;r.open();bad++}else{n++;rows.splice(rows.indexOf(r),1);r.d.remove()}});
    /* 新部位全部加完才算一次停損，不受加入順序影響 */
    positions().filter(p=>!was.has(p.pid)).forEach(p=>{const k=planStop(p);if(k.plan>0)setRule(p,k.plan)});
    if(n)redo();
    if(bad){count();msg.textContent=(n?'已加入 '+n+' 筆，':'')+'還有 '+bad+' 筆要修改。';return}
    box.replaceChildren();$('o_msg').textContent='已加入 '+n+' 筆買進，一般策略的停損價已依 1% 上限自動算好。加錯了可以到「交易紀錄」刪除。'.replace('1%',S.risk+'%');
  };
  bar.append(ok,more,no);
  const dated=found.length>0&&found.every(x=>x.date);
  box.replaceChildren(el('p','找到 '+found.length+' 筆。請對照截圖核對股數和成本均價，再按加入。','mut'),...lack.map(t=>el('p',t,'warn')),...(dated?[el('p','買進日期已從截圖帶入。','mut')]:[al,el('p','截圖沒有買進日期的，先填前一個交易日。請改成實際日期，股利、停損提醒和 K 線上的進場點才會正確。','mut')]),tl,th,list,cash,msg,bar);
}
async function shotReady(){
  await updatePrices();if(!PX.ix||!Object.keys(PX.names).length)throw new Error('feed');
  if(PX.closeDay!==PX.latest){const f=await feed(PX.latest+'.json?v='+PX.ix.days[PX.latest],{cache:'force-cache'});PX.close=Object.fromEntries(Object.entries(f.c).map(([k,v])=>[k,v[0]]));PX.closeDay=PX.latest}
}
const shotError=e=>e.message==='feed'?'行情資料沒有載入，請連線後再試。':e.message==='lib'?'辨識工具下載失敗，請連線後再試。':'這張圖讀不出來，請換一張截圖再試。';
async function shots(files){
  const say=t=>$('o_msg').textContent=t,list=[...files];if(!list.length)return;$('o_out').replaceChildren();$('o_pick').disabled=true;
  try{
    say('準備行情資料…');await shotReady();
    let i=0;OCR.say=m=>{const p=Math.round((m.progress||0)*100);say(m.status==='recognizing text'?'辨識第 '+(i+1)+' / '+list.length+' 張… '+p+'%':'第一次使用要下載辨識工具（約 5 MB）…')};
    const got=[],lack=[];for(;i<list.length;i++){say('辨識第 '+(i+1)+' / '+list.length+' 張…');const one=await readShot(list[i]);if(one.need>one.length)lack.push('第 '+(i+1)+' 張應該有 '+one.need+' 筆，只讀到 '+one.length+' 筆。漏掉的請按「自己加一筆」補上。');one.forEach(x=>{const k=got.findIndex(y=>y.shot!==i&&y.code===x.code&&y.kid===x.kid&&(x.date||y.date?x.date===y.date&&x.qty===y.qty&&x.cost===y.cost:true));x.shot=i;if(k<0)got.push(x);else if(x.ok>got[k].ok||x.ok===got[k].ok&&x.score>got[k].score)got[k]=x})}
    say(got.length?'':'沒有認出持股。請確認截圖有股名或代號、股數和成本均價，也可以在下面自己填。');shotReview(got,lack);
  }catch(e){console.error(e);say(shotError(e))}
  finally{OCR.say=null;$('o_pick').disabled=false;$('o_file').value=''}
}
$('o_pick').onclick=()=>$('o_file').click();
$('o_file').onchange=e=>shots(e.target.files);
