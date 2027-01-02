/* 用成交明細截圖新增部位。辨識和 import.js 共用，圖片不上傳。
   1. tradesIn()：每一列找出 日期、買賣、股數、成交價，用 股數 × 成交價 ＝ 成交金額、金額 ± 手續費 ∓ 交易稅 ＝ 收付金額 反驗
   2. replay()：依日期重走一遍。同一天買又賣的現貨算現沖，其餘先進先出；剩下的是持有中，賣完的是已結束
   3. costCheck()：手續費和交易稅跟設定不同時跳出視窗 */
const TW={q:/股數|數量|張數/,p:/單價|成交價(?!金)|價格|均價/,a:/價金|成交金額|金額/,f:/手續費/,t:/交易稅|證交稅|稅/,n:/收付|應收|應付|淨/};
/* 在一列的數字裡找出股數、成交價、手續費、交易稅。range 是當天的 [最低, 最高] */
function solveTrade(nums,heads,lots,range){
  const N=nums.filter(n=>!n.pct).map(n=>({...n,v:Math.abs(n.v)})),under=(n,re)=>heads.some(h=>re.test(h.t)&&(h.y1<=n.y&&Math.min(h.x1,n.x1)-Math.max(h.x0,n.x0)>0||Math.abs((h.y0+h.y1)/2-n.y)<(h.y1-h.y0)*.8&&h.x1<=n.x0+5&&n.x0-h.x1<(h.y1-h.y0)*12));
  const close1=(a,b,t)=>Math.abs(a-b)<=t;let best=null;
  for(const Q of N){
    if(Q.dec||!(Q.v>0)||Q.v>1e7)continue;
    for(const mul of lots&&Q.v<1000?[1000,1]:[1])for(const P of N){
      if(P===Q||!(P.v>0)||P.v>2e4)continue;
      const q=Q.v*mul,a=P.v*q,fit=!range||P.v>=range[0]*.995&&P.v<=range[1]*1.005;if(a<1)continue;
      let s=(fit?range?2:0:-3)+(under(Q,TW.q)?1:0)+(under(P,TW.p)?1:0)+(P.dec?.3:0)+(q%1000?0:.3)+(q<100?-.5:0),amount=false;
      const rest=N.filter(n=>n!==Q&&n!==P),A=rest.find(n=>close1(n.v,a,1)&&n.v>Math.max(q,P.v));if(A){s+=4;amount=true}
      if(!amount&&!(under(Q,TW.q)&&under(P,TW.p))&&!(fit&&range))continue;
      /* 手續費不會超過成交金額的 0.2% 或 50 元；交易稅是已知稅率之一 */
      const fees=[null,...rest.filter(n=>n!==A&&!n.dec&&n.v<=Math.max(50,a*.002)&&n.v<a)],taxes=[null,...rest.filter(n=>n!==A&&!n.dec&&(n.v===0||[.3,.15,.1].some(r=>close1(n.v,a*r/100,1.5))))];
      let top={s:0,f:null,t:null,side:0,net:false};
      for(const f of fees)for(const t of taxes){
        if(f&&f===t)continue;let z=0;const F=f?.v||0,X=t?.v||0;
        if(f)z+=under(f,TW.f)?1.2:.2;if(t)z+=under(t,TW.t)?1.2:t.v>0?.5:.1;
        const others=rest.filter(n=>n!==A&&n!==f&&n!==t),buy=f&&others.some(n=>close1(n.v,a+F,1)),sell=f&&others.some(n=>close1(n.v,a-F-X,1));
        let side=0;if(buy&&!X){z+=4;side=1}else if(sell){z+=4+(X?1:0);side=-1}else if(X>0)side=-1;
        if(z>top.s)top={s:z,f,t,side,net:buy||sell};
      }
      s+=top.s;if(!best||s>best.s)best={s,q,p:P.v,amount,fit,fee:top.f?top.f.v:null,tax:top.t?top.t.v:null,side:top.side,net:top.net,a};
    }
  }
  return best;
}
/* 沒有年份的日期（12/30），取最近一次的那天 */
function shortDate(t){
  const m=noDate(t).match(/(?<![\d/.])(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])(?![\d/])/);if(!m)return '';
  const y=+today().slice(0,4),d=x=>x+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');return d(y)<=today()?d(y):d(y-1);
}
/* 股名有罕字、整個認不出來的列：用讀對的那幾個字加上當天股價去推。每一列投票，只有一個答案才採用 */
function nameHints(rows){
  stockIn('');const out=new Map(),L=rows.map(r=>{
    const text=r.s.map(s=>s.t).join(' ');if(!/[買賣]/.test(text)||/\d{1,2}:\d\d|日期|成交[日價]/.test(text)||stockIn(text))return null;
    const date=dateIn(text)||shortDate(text),name=rare(noDate(text)).replace(/調整|功能/g,'').match(/[\u4e00-\u9fff]+/g)?.join('').split(/融|資|現|券|沖|買|賣/)[0]||'';
    return date&&PX.range?.[date]&&name.length>1?{m:r.m,date,name,nums:r.s.flatMap(numsIn).map(n=>n.v)}:null}).filter(Boolean);
  /* 長度相同、只差一個字，而且至少有一個字對 */
  const like=(a,n)=>{for(let i=0;i+n.length<=a.length;i++){let same=0;for(let k=0;k<n.length;k++)if(a[i+k]===n[k])same++;if(same&&same>=n.length-1)return true}return false};
  let left=L;
  while(left.length){
    const score=LOOK.n.map(([code,n])=>[code,left.reduce((s,r)=>{const g=PX.range[r.date][code];return s+(like(r.name,n)&&g&&r.nums.some(v=>v>=g[0]*.995&&v<=g[1]*1.005)?1:0)},0),n]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);
    if(!score.length||score[1]&&score[1][1]===score[0][1])break;
    const [code,,n]=score[0],hit=left.filter(r=>like(r.name,n));hit.forEach(r=>out.set(r.m,code));left=left.filter(r=>!hit.includes(r));
  }
  return out;
}
/* 整張都認不出股名時，至少把每一列列出來讓使用者補，不要只說讀不到 */
function bareRows(rows){
  const heads=rows.flatMap(r=>r.s.filter(s=>Object.values(TW).some(w=>w.test(s.t))));
  return rows.flatMap(r=>{const text=r.s.map(s=>s.t).join(' '),date=dateIn(text)||shortDate(text),nums=r.s.flatMap(numsIn);if(!date||nums.length<2||/\d{1,2}:\d\d/.test(text))return [];
    const x=solveTrade(nums,heads,false);return [{y:r.m,h:r.h,code:'',date,kid:/資/.test(text)?'margin':'cash',short:false,dt:/沖/.test(text),side:/賣/.test(text)?-1:/買/.test(text)?1:x?.side||0,qty:x?.q||0,price:x?.p||0,fee:x?.fee??null,tax:x?.tax??null,ok:false,score:x?.s||0}]});
}
function tradesIn(words){
  const R0=rowsOf(words),B=bandsIn(words,Object.values(TW),nameHints(R0));if(!B)return bareRows(R0);
  const day=t=>dateIn(t)||shortDate(t),top=B.list[0].top,stamps=B.rows.map(r=>({m:r.m,t:r.s.map(s=>s.t).join(' ')})).filter(r=>!/\d{1,2}:\d\d/.test(r.t)&&!/[~～至]/.test(r.t)).map(r=>({m:r.m,d:day(r.t),alone:!/[\d\u4e00-\u9fff]/.test(noDate(r.t).replace(/(?<!\d)\d{1,2}\/\d{1,2}(?!\d)/,'').replace(/[（(]?(星期|週)?[一二三四五六日][）)]?/g,''))})).filter(r=>r.d),
    /* 日期自成一行、放在每一組上方的版面 */
    titled=stamps.some(s=>s.alone&&s.m<top)&&stamps.every(s=>s.alone);
  const read=mode=>B.cut(mode).map(({m,text,nums})=>{
    /* 自己那段沒有日期，就用上方最近的日期標題 */
    const date=!titled&&day(text)||stamps.filter(s=>s.m<m.top).pop()?.d||'',clean=nums.filter(n=>!/^\d{1,2}$/.test(String(n.v))||!shortDate(text)||!shortDate(text).slice(5).split('-').map(Number).includes(n.v)||n.v>31);
    let code=m.code,r=solveTrade(clean,B.heads,B.lots,PX.range?.[date]?.[code]);
    /* 價格不在當天高低點內：可能是股名認錯一個字（富喬讀成富裔）。找只差一個字、價格又符合的，同一頁出現過的優先 */
    if(PX.range?.[date]&&!r?.fit){
      const n=plain(PX.names[code]),alt=LOOK.n.filter(([c,x])=>c!==code&&near1(x,n)&&PX.range[date][c]).map(([c])=>[c,solveTrade(clean,B.heads,B.lots,PX.range[date][c])]).filter(x=>x[1]?.fit),here=alt.filter(x=>B.list.some(y=>y.code===x[0]));
      const hit=here.length===1?here[0]:!here.length&&alt.length===1?alt[0]:null;if(hit)[code,r]=hit;
    }
    const word=text.replace(/買賣別?|買進均|賣出均/g,'');
    const said=/賣|現沖賣/.test(word)?-1:/買/.test(word)?1:0,side=said||r?.side||0,ok=!!r&&r.s>=4&&(r.amount||r.net)&&r.fit&&!!date&&side!==0&&!(said&&r.side&&said!==r.side)&&!m.hint;
    return {y:m.top,h:B.h,code,date,kid:/融資|資買|資賣|[(（ ]資[)） ]/.test(' '+text+' ')?'margin':'cash',short:/融券|券買|券賣/.test(text),dt:/沖/.test(text),side,qty:r?.q||0,price:r?.p||0,fee:r?.fee??null,tax:r?.tax??null,checked:!!r?.net,ok,score:r?.s||0};
  });
  const a=read(0),b=read(1),sum=l=>l.reduce((s,x)=>s+x.score,0),best=sum(b)>sum(a)?b:a;
  /* 有日期和好幾個數字、卻認不出股名的列，也列出來讓使用者補，不要默默漏掉 */
  const lost=titled?[]:B.rows.filter(r=>!B.list.some(m=>Math.abs(m.top-r.m)<B.h*1.3||Math.abs(m.last-r.m)<B.h*1.3)).flatMap(r=>{const text=r.s.map(s=>s.t).join(' '),date=day(text),nums=r.s.flatMap(numsIn);if(!date||nums.length<3||/\d{1,2}:\d\d/.test(text))return [];
    const x=solveTrade(nums,B.heads,B.lots);return x&&x.amount?[{y:r.m,h:B.h,code:'',date,kid:/資/.test(text)?'margin':'cash',short:false,dt:/沖/.test(text),side:/賣/.test(text)?-1:/買/.test(text)?1:x.side,qty:x.q,price:x.p,fee:x.fee,tax:x.tax,ok:false,score:x.s}]:[]});
  /* 已實現損益頁上方有券商算好的總損益，用來整頁驗算 */
  const sum1=B.rows.map(r=>tidy(r.s.map(s=>s.t).join(' ')).match(/損益\s*[:：]?\s*([+-]?\d[\d,]*)(?![\d.%])/)).find(Boolean),total=sum1?+sum1[1].replace(/,/g,''):null,sum2=B.rows.map(r=>tidy(r.s.map(s=>s.t).join(' ')).match(/損益率\s*[:：]?\s*([+-]?\d+(?:\.\d+)?)/)).find(Boolean),yld=sum2?+sum2[1]:null;
  const all=[...best,...lost].filter(x=>x.qty||x.side||x.date).map(x=>({...x,total,yld})).sort((p,q)=>p.y-q.y);setRatio(all);fillPrice(all);
  /* 對上了就不用再換方式重讀 */
  all.forEach(x=>x.alts=x.qty&&x.price?[[x.qty,x.price]]:[]);settlePage(all);
  return all;
}
/* 每次讀到的股數和價格可能不同。有券商損益時，從候選裡挑和券商差額最小的組合 */
function settlePage(rows){
  const good=()=>{setRatio(rows);return gapOk(pageGap(rows),rows)},done=()=>{rows.forEach(x=>{x.ok=true;x.total1=true});return true};
  if(!rows.length||rows[0].total==null)return false;
  if(good())return done();
  const was=rows.map(x=>[x.qty,x.price]),opt=rows.map(x=>x.alts?.length?x.alts:[[x.qty,x.price]]),n=opt.reduce((a,o)=>a*o.length,1);let hit=null,low=Infinity;
  if(n>1&&n<=400)for(let i=0;i<n;i++){let k=i;rows.forEach((x,j)=>{const o=opt[j];[x.qty,x.price]=o[k%o.length];k=Math.floor(k/o.length)});setRatio(rows);const g=pageGap(rows);if(gapOk(g,rows)&&Math.abs(g)<low-.5){low=Math.abs(g);hit=rows.map(x=>[x.qty,x.price])}}
  rows.forEach((x,j)=>[x.qty,x.price]=hit?hit[j]:was[j]);setRatio(rows);return hit?done():false;
}
/* 兩次讀法的同一列合併，留下對得上的那個 */
const pickTrade=(a,b)=>{
  const out=[...a];
  for(const y of b){const i=out.findIndex(x=>(x.code===y.code||!x.code||!y.code)&&Math.abs(x.y-y.y)<x.h*1.1);if(i<0){if(!out.some(x=>Math.abs(x.y-y.y)<x.h*.9))out.push(y);continue}
    const x=out[i],best=!x.code&&y.code?y:x.code&&!y.code?x:y.ok>x.ok||y.ok===x.ok&&y.score>x.score?y:x,o=best===y?x:y;const alts=[...new Map([...(x.alts||[]),...(y.alts||[])].map(a=>[a.join(),a])).values()];out[i]={...best,alts,total:best.total??o.total,yld:best.yld??o.yld,date:best.date||o.date,side:best.side||o.side,dt:x.dt||y.dt,kid:x.kid==='margin'||y.kid==='margin'?'margin':'cash'}}
  const all=out.filter(x=>x.qty||x.side||x.date).sort((p,q)=>p.y-q.y);if(!all.every(x=>x.total1))settlePage(all);return all;
};
/* 讀完後用當天的最高最低價再核一次 */
async function dayRange(dates){
  PX.range=PX.range||{};
  await Promise.all([...new Set(dates)].filter(d=>PX.ix.days[d]&&!PX.range[d]).map(async d=>{const f=await feed(d+'.json?v='+PX.ix.days[d],{cache:'force-cache'});PX.range[d]=Object.fromEntries(Object.entries(f.c).map(([k,v])=>[k,[v[1]??v[0],v[3]??v[0]]]))}));
}

/* ---- 統計部位 ----
   rows: [{sym, kid, side, date, qty, price, dt?, tax}]。need: {代號:類型: {price, date}} 是截圖之前就有的部位成本。
   直接改動 T；preview 時由呼叫的人先換成複本 */
function replay(rows,need,tag){
  const res=new Map(),err=[],L=[...rows].sort((a,b)=>a.date.localeCompare(b.date)),was=new Set(positions().map(p=>p.pid));
  const key=r=>keyOf(r.sym)+(r.kid==='margin'?':margin':''),of=r=>{const k=key(r);return res.get(k)||res.set(k,{key:k,sym:r.sym,kid:r.kid,buys:0,sells:0,dayTrades:0,short:0}).get(k)};
  L.forEach(r=>{const o=of(r);r.side>0?o.buys+=r.qty:o.sells+=r.qty});
  const fail=(r,e)=>{if(e)err.push({r,e});return !!e},avg=l=>l.reduce((a,r)=>a+r.qty*r.price,0)/l.reduce((a,r)=>a+r.qty,0);
  for(const [id,l] of byCode(L,r=>r.date+'|'+key(r))){
    const B=l.filter(r=>r.side>0),X=l.filter(r=>r.side<0),b=B.reduce((a,r)=>a+r.qty,0),x=X.reduce((a,r)=>a+r.qty,0),o=of(l[0]);
    /* 現沖：截圖的交易稅是一般稅率時，代表券商沒有當成現沖，照一般買賣算 */
    const full=X.some(r=>r.tax>0&&!isEtf(r.sym)&&Math.abs(r.tax-r.qty*r.price*S.taxS/100)<=2&&!r.dt),m=l[0].kid==='cash'&&!full?Math.min(b,x):0;
    if(m){const e=closed({sym:l[0].sym,price:+avg(B).toFixed(4),exit:+avg(X).toFixed(4),qty:m,date:l[0].date,tag,dt:true});if(!fail(l[0],e))o.dayTrades+=m}
    const cut=(rs,skip)=>rs.map(r=>{const k=Math.min(skip,r.qty);skip-=k;return {...r,qty:r.qty-k}}).filter(r=>r.qty);
    /* 有現沖時，剩下的用當天均價，和現沖那邊一致 */
    const own=(r,from)=>{if(r.ratio!=null&&r.kid==='margin'&&T.length>from){const t=T[T.length-1];t.loan=Math.floor(t.entry*t.qty*r.ratio/1000)*1000}};
    for(const r of cut(B,m)){const from=T.length;if(!fail(r,buy({sym:r.sym,price:m?+avg(B).toFixed(4):r.price,qty:r.qty,date:r.date,tag,kid:r.kid,old:true})))own(r,from)}
    for(const r of cut(X,m)){
      const price=m?+avg(X).toFixed(4):r.price,p=posByKey(key(r)),have=p?p.lots.filter(t=>t.date<=r.date).reduce((a,t)=>a+t.qty,0):0,n=Math.min(have,r.qty),miss=r.qty-n;
      if(n&&fail(r,sell(p,price,n,r.date,[null,'由成交截圖匯入'])))continue;
      if(miss){const c=need[key(r)];if(c?.price>0){const e=closed({sym:r.sym,price:c.price,exit:price,qty:miss,date:c.date&&c.date<=r.date?c.date:r.date,exitDate:r.date,tag,kid:r.kid,why:'由成交截圖匯入'});fail(r,e)}else o.short+=miss}
    }
  }
  positions().filter(p=>!was.has(p.pid)).forEach(p=>{const k=planStop(p);if(k.plan>0)setRule(p,k.plan)});
  return {res:[...res.values()],err};
}
/* 記下是哪幾筆成交產生的，下次截圖拍到同一筆才認得出來（現沖會把當天的買賣合成均價，不能只比價格） */
const sigOf=r=>[r.date,r.side,r.qty,r.price].join('|');
function stamp(rows){rows.forEach(r=>{const t=T.filter(t=>keyOf(t.sym)===keyOf(r.sym)&&(r.side>0?t.date:t.exitDate)===r.date).pop();if(t)t.imp=[...new Set([...(t.imp||[]),sigOf(r)])]})}
/* 在複本上算一次，不動真正的紀錄 */
function dryRun(rows,need,tag){
  const keep=T;T=JSON.parse(JSON.stringify(keep));const ids=new Set(T.map(t=>t.sid).filter(Boolean));
  try{
    const out=replay(rows,need,tag);
    out.res.forEach(o=>{const p=posByKey(o.key),done=sales(T).filter(x=>x.t.sid&&!ids.has(x.t.sid)&&keyOf(x.t.sym)===keyOf(o.sym)&&(x.t.kind||'cash')===(o.kid==='margin'?'margin':'cash'));
      o.left=p?.qty||0;o.entry=p?.entry;o.pnl=done.reduce((a,x)=>a+x.pnl,0);o.done=done.reduce((a,x)=>a+x.qty,0)});
    return out;
  }finally{T=keep}
}

/* 融資成數每檔、每段時間不同。損益率 ＝ 損益 ÷ 自備款，反推當時借了幾成 */
function setRatio(rows){
  const {total,yld}=rows[0]||{},B=rows.filter(x=>x.kid==='margin'&&x.side>0&&x.qty>0&&x.price>0);if(!total||!yld||!B.length||rows.some(x=>x.kid!=='margin'))return;
  const lo=Math.abs(total/(Math.abs(yld)+.006)*100),hi=Math.abs(yld)>.006?Math.abs(total/(Math.abs(yld)-.006)*100):Infinity;
  const r=[.6,.5,.4,.3,.2,0].find(z=>{const own=B.reduce((a,x)=>{const c=x.qty*x.price;return a+c+Math.floor(c*S.feeP/100)-Math.floor(c*z/1000)*1000},0);return own>=lo-2&&own<=hi+2});
  if(r!=null)rows.forEach(x=>x.ratio=r);
}
/* 整頁只有一筆的價格沒讀到：在當天高低點之間，找唯一能讓損益和券商相同的價格 */
function fillPrice(rows){
  const bad=rows.filter(x=>!(x.price>0)),x=bad[0];if(bad.length!==1||rows[0].total==null||!x.code||!x.side||!x.date)return;
  const r=PX.range?.[x.date]?.[x.code],q=rows.reduce((a,y)=>y===x||y.code!==x.code||y.kid!==x.kid?a:a-y.side*y.qty,0)*x.side,was={...x};if(!r||!(q>0))return;
  x.qty=q;let best=null;
  for(let p=r[0],n=0;p<=r[1]+1e-9&&n<600;n++){x.price=p;setRatio(rows);const g=pageGap(rows);if(g!=null&&gapOk(g,rows)&&(!best||Math.abs(g)<Math.abs(best.g)))best={p,g};p=toTick(p*1.00001+.0001,isEtf(x.code),true)}
  if(best){x.price=best.p;x.guess=true;setRatio(rows)}else{Object.assign(x,was);rows.forEach(y=>delete y.ratio)}
}
/* 只用這一頁的成交重算損益，和券商顯示的比。先照目前設定算，再把「逐筆折扣／單月退佣」對調算一次，取接近的。
   回傳 {gap 差額, flip 是否要換成另一種才對得上, mine 照目前設定的損益}，算不出來是 null */
function pageFit(rows){
  const keep=T,was=S.rebate,L=rows.filter(x=>x.code&&x.side&&x.date&&x.qty>0&&x.price>0);if(rows[0]?.total==null||L.length!==rows.length)return null;
  const calc=d=>{S.rebate=d;T=[];const o=replay(L.map(x=>({...x,sym:resolveSym(x.code)})),{},'');return o.err.length||o.res.some(z=>z.short)||positions().length?null:T.reduce((a,t)=>a+pnlOf(t),0)};
  try{const mine=calc(was);if(mine==null)return null;const other=calc(was==='1'?'0':'1'),a=mine-rows[0].total,b=other-rows[0].total;return Math.abs(a)<=Math.abs(b)?{gap:a,flip:false,mine}:{gap:b,flip:true,mine}}finally{T=keep;S.rebate=was}
}
const pageGap=rows=>pageFit(rows)?.gap??null;
/* 容許的差額：融資利率不同、四捨五入 */
const gapOk=(g,rows)=>g!=null&&Math.abs(g)<=3+(rows.some(x=>x.kid==='margin')?rows.reduce((a,x)=>a+x.qty*x.price,0)*.0004:0);

/* ---- 手續費與交易稅核對 ---- */
function costCheck(rows,pages=[]){
  const out=[],add=(k,name,v,why)=>{if(v!=null&&Math.abs(v-S[k])>1e-9)out.push({k,name,v,why})},good=rows.filter(r=>r.qty>0&&r.price>0&&r.ok&&!r.total1); /* 整頁和券商損益相符的，費用和稅一定對，讀糊的數字不能拿來改設定 */
  /* 折數：找一個能同時解釋最多筆手續費的折數，優先常見的折數。收 1 元或 20 元的多半是最低收費，不拿來推折數 */
  const F=good.filter(r=>r.fee>0).map(r=>({a:r.qty*r.price,f:r.fee,odd:r.qty<1000,day:!!r.day})),prop=(x,d)=>Math.floor(x.a*S.feeP/100*d/10+1e-6);
  if(F.some(x=>Math.abs(fee(x.a,x.odd?1:1000,x.day)-x.f)>1)){
    const month=S.rebate==='1',D=month?{false:10,true:10}:{false:S.disc,true:S.discD};
    /* 一般交易和現沖的折數可能不同，分開推算 */
    for(const day of [false,true]){
      const now=D[day],big=F.filter(x=>x.day===day&&x.f!==1&&x.f!==20).sort((a,b)=>b.a-a.a),hits=d=>big.filter(x=>Math.abs(prop(x,d)-x.f)<=1).length;if(!big.length||!(S.feeP>0))continue;
      const near=big[0].f/(big[0].a*S.feeP/100)*10,best=[now,10,9,8,7.5,7,6.5,6,5.5,5,4.5,4,3.8,3.5,3,2.8,2.5,2.3,2,1.8,1.7,1.68,1.5,1.2,1,+near.toFixed(1),+near.toFixed(2)].filter(x=>x<=10).sort((a,b)=>hits(b)-hits(a))[0];
      /* 截圖是全額、但使用者已經設了折數：券商先收全額再退佣，不用改 */
      if(best!=null&&hits(best)>=Math.ceil(big.length/2)){D[day]=best;if(month&&best<10&&!out.some(x=>x.k==='rebate'))out.push({k:'rebate',name:'手續費怎麼折',v:'0',why:'截圖裡每一筆都已經是折扣後的手續費'});if(!(best===10&&now<10))add(day?'discD':'disc',day?'現沖手續費折數':'手續費折數',best,'截圖裡'+(day?'現沖 ':' ')+money(big[0].a)+' 元收 '+money(big[0].f)+' 元')}
    }
    for(const [k,name,odd] of [['min','整股最低手續費（元）',false],['minO','零股最低手續費（元）',true]]){
      const l=F.filter(x=>x.odd===odd),low=l.filter(x=>x.f<S[k]&&prop(x,D[x.day])<=x.f+1),high=l.filter(x=>x.f>S[k]&&x.f>prop(x,D[x.day])+1);
      if(low.length)add(k,name,Math.min(...low.map(x=>x.f)),'截圖裡最低收 '+Math.min(...low.map(x=>x.f))+' 元');
      else if(high.length&&high.every(x=>x.f===high[0].f))add(k,name,high[0].f,'截圖裡最低收 '+high[0].f+' 元');
    }
  }
  /* 稅率 */
  for(const [k,name,test] of [['taxS','股票證交稅（%）',r=>!isEtf(r.sym)&&!r.day],['taxD','現股當沖證交稅（%）',r=>!isEtf(r.sym)&&r.day],['taxE','ETF 證交稅（%）',r=>isEtf(r.sym)&&!isBond(r.sym,r.date)],['taxB','債券 ETF 證交稅（%）',r=>isBond(r.sym,r.date)]]){
    const l=good.filter(r=>r.side<0&&r.tax!=null&&test(r)),bad=l.filter(r=>Math.abs(r.tax-r.qty*r.price*S[k]/100)>1.5);
    if(l.length&&bad.length===l.length){const x=l.sort((a,b)=>b.qty*b.price-a.qty*a.price)[0],v=x.tax/(x.qty*x.price)*100;if(k!=='taxB'&&v<.05)continue;const std=[.3,.15,.1,0].find(z=>l.every(r=>Math.abs(r.tax-r.qty*r.price*z/100)<=1.5));add(k,name,std??+v.toFixed(3),'截圖賣出 '+money(x.qty*x.price)+' 元收 '+money(x.tax)+' 元')}
  }
  /* 融資年利率：找一個讓每一頁都和券商損益相同的利率，優先 0.25 的倍數 */
  const P=pages.filter(l=>l.some(x=>x.kid==='margin')&&gapOk(pageGap(l),l));
  if(P.length&&!out.length){
    const now=S.rate,off=v=>{S.rate=v;try{return P.reduce((a,l)=>a+Math.abs(pageGap(l)),0)}finally{S.rate=now}},had=off(now);
    if(had>=1){let best=now,low=had;for(const step of [.25,.05])for(let v=3;v<=12;v=+(v+step).toFixed(2)){const x=off(v);if(x<low-.5){low=x;best=v}}if(low<1)add('rate','融資年利率（%）',best,'這樣算出的損益才和券商顯示的相同')}
  }
  return out;
}
/* 跳出視窗，讓使用者當場改設定。done(true) 代表改了 */
function costDialog(list,done){
  document.querySelector('dialog.cost')?.remove();
  const d=el('dialog',null,'cost'),row=el('div',null,'row'),yes=el('button','更新設定','pri'),no=el('button','維持原設定'),msg=el('p',null,'neg'),ins=list.map(x=>{const l=el('label',x.name),i=el('input');i.type='number';i.step='any';i.value=x.v;if(x.k!=='rebate'){l.append(el('i','設定是 '+S[x.k]+'。'+x.why),i);return [x.k,i,l]}
    const s=el('select');[['0','逐筆折扣'],['1','單月退佣']].forEach(([v,n])=>s.add(new Option(n,v)));s.value=x.v;l.append(el('i','設定是'+(S.rebate==='1'?'單月退佣':'逐筆折扣')+'。'+x.why),s);return [x.k,s,l]});
  msg.setAttribute('role','alert');row.append(yes,no);
  d.append(el('h2','你的費用和設定不同'),el('p','以截圖上的損益為準，推算出下面的設定，可以直接改。更新後，所有交易的損益都會重算。','mut'),...ins.map(x=>x[2]),...(list.some(x=>x.k.startsWith('disc'))&&!list.some(x=>x.k==='rebate')?[el('p','如果券商是先收全額、月底再退，請到「設定」把「手續費怎麼折」改成單月退佣。','mut')]:[]),msg,row);
  yes.onclick=()=>{for(const [k,i] of ins){if(k==='rebate')continue;const v=+i.value,cap=k==='rate'?30:k.startsWith('disc')?10:k==='min'||k==='minO'?1e4:1;if(i.value.trim()===''||!(v>=0&&v<=cap)){msg.textContent='數字要在 0 到 '+cap+' 之間。';i.focus();return}}const was=S.rate;ins.forEach(([k,i])=>S[k]=k==='rebate'?i.value:+i.value);
    /* 利率記在每一批融資上，用舊設定記的一起換 */
    if(S.rate!==was)T.forEach(t=>{if(t.kind==='margin'&&t.rate===was)t.rate=S.rate});d.close();d.remove();unsaved=false;save();refresh();updatePrices();done?.(true)};
  no.onclick=()=>{d.close();d.remove();done?.(false)};d.addEventListener('cancel',()=>{d.remove();done?.(false)});
  document.body.append(d);d.showModal();
}

/* ---- 核對畫面 ---- */
function tradeRow(x,again){
  const d=el('div',null,'edit shot'),g=el('div',null,'grid'),on=el('input'),lab=(s,n)=>{const l=el('label',s);l.append(n);return l},pickOf=l=>{const n=el('select');l.forEach(([v,t])=>n.add(new Option(t,v)));return n},sym=el('input'),side=pickOf([['','請選擇'],['1','買進'],['-1','賣出']]),kid=pickOf([['cash','現貨'],['margin','融資']]),dt=el('input'),q=numeric(el('input')),p=numeric(el('input')),h=el('label',null,'pickrow'),title=el('b'),state=el('span',null,'chip'),sum=el('div',null,'shotsum'),line=el('span'),edit=el('button','修改','small'),tip=el('div',null,'mut');
  on.type='checkbox';dt.type='date';dt.max=today();dt.value=x.date||'';sym.value=x.code?x.code+' '+(PX.names[x.code]||''):'';side.value=x.side?String(x.side):'';kid.value=x.kid||'cash';q.value=x.qty?group(x.qty):'';p.value=x.price?group(x.price):'';
  let touched=false;const get=()=>({sym:resolveSym(sym.value),side:+side.value,kid:kid.value,date:dt.value,qty:num(q.value),price:num(p.value),fee:touched?null:x.fee,tax:touched?null:x.tax,dt:x.dt,ok:x.ok,ratio:x.ratio});
  const full=()=>{const r=get();return !!(r.sym&&r.side&&r.date&&r.date<=today()&&Number.isInteger(r.qty)&&r.qty>0&&r.price>0)};
  /* 已經記錄過的同一筆 */
  const dup=()=>{const r=get();return T.some(t=>keyOf(t.sym)===keyOf(r.sym)&&t.imp?.includes(sigOf(r)))||ledger(T.filter(t=>keyOf(t.sym)===keyOf(r.sym))).some(y=>y.date===r.date&&!!y.buy===r.side>0&&y.qty===r.qty&&Math.abs(y.price-r.price)<.006)};
  const show=()=>{const r=get();title.textContent=(r.side>0?'買 ':r.side<0?'賣 ':'')+(r.sym||'新的一筆');title.className=r.side>0?'up':r.side<0?'down':'';
    state.textContent=touched?'已修改':x.short?'融券，不支援':!full()?'缺資料，請補上':x.guess?'價格由券商損益反推':x.total1?'和券商損益相符':x.ok?'數字相符':'請核對數字';state.classList.toggle('bad',!full()||!touched&&!!(!x.ok||x.short));
    line.textContent=(r.date?md(r.date):'沒有日期')+'　'+KN[r.kid]+'　'+(r.qty&&r.price?money(r.qty)+' 股 × '+p4(r.price):'股數或價格沒讀到')+(r.fee!=null?'　費 '+money(r.fee):'')+(r.tax?'　稅 '+money(r.tax):'');
    const k=dup();tip.textContent=k?'這筆已經在交易紀錄裡，預設不加入。':'';tip.hidden=!k};
  on.checked=full()&&!x.short&&!dup();
  [sym,q,p].forEach(n=>n.addEventListener('input',()=>{touched=true;show();again()}));[side,kid,dt].forEach(n=>n.addEventListener('change',()=>{touched=true;show();again()}));on.onchange=again;
  edit.onclick=()=>{g.hidden=!g.hidden;edit.textContent=g.hidden?'修改':'收合'};g.hidden=!!(x.ok&&full());if(!g.hidden)edit.textContent='收合';
  h.append(on,title,state);sum.append(line,edit);g.append(lab('買賣',side),lab('股票',sym),lab('股數',q),lab('成交價',p),lab('成交日期',dt),lab('類型',kid));d.append(h,sum,g,tip);show();
  return {d,on,get,full,open(){g.hidden=false;edit.textContent='收合'}};
}
function tradeReview(found,notes=[]){
  const box=$('d_out'),rows=[],need={},sums=el('div'),list=el('div'),bar=el('div',null,'row'),ok=el('button','','pri'),more=el('button','自己加一筆'),no=el('button','取消'),msg=el('p',null,'neg'),tg=tagPick(),tl=el('label','全部套用的策略'),det=el('details');msg.setAttribute('role','alert');
  const chosen=()=>rows.filter(r=>r.on.checked&&r.full()).map(r=>r.get());
  const again=()=>{
    const L=chosen(),out=L.length?dryRun(L,need,tg.value):{res:[],err:[]};ok.textContent=L.length?'加入 '+L.length+' 筆成交':'請先勾選';ok.disabled=!L.length||out.res.some(o=>o.short)||out.err.length>0;
    const keep=document.activeElement?.dataset?.need,at=document.activeElement?.selectionStart;
    sums.replaceChildren(...out.res.map(o=>{
      const d=el('div',null,'tsum'),h=el('div'),t=[];h.append(el('span',o.sym+(o.kid==='margin'?'（融資）':'')),el('span',o.short?'缺買進紀錄':o.left?'持有中 '+money(o.left)+' 股':'已結束',o.short?'neg':''));d.append(h);
      if(o.buys)t.push('買 '+money(o.buys)+' 股');if(o.sells)t.push('賣 '+money(o.sells)+' 股');if(o.dayTrades)t.push('其中現沖 '+money(o.dayTrades)+' 股');if(o.left)t.push('均價 '+p4(o.entry));
      const l=el('div',t.join('，'),'mut');if(o.done)l.append('，已實現 ',el('b',sgn(o.pnl)+' 元',dir(o.pnl)));d.append(l);
      const c=need[o.key];
      if(o.short||c){const g=el('div',null,'grid'),p=numeric(el('input')),dt=el('input'),lp=el('label','原本的買進均價'),ld=el('label','買進日期（可留空）');p.dataset.need=o.key;dt.type='date';dt.max=today();p.value=c?.price?group(c.price):'';dt.value=c?.date||'';
        const set=()=>{need[o.key]={price:num(p.value),date:dt.value};again()};p.addEventListener('input',set);dt.addEventListener('change',set);lp.append(p);ld.append(dt);g.append(lp,ld);
        if(o.short)d.append(el('div','賣出比買進多 '+money(o.short)+' 股，買進的紀錄不在截圖裡。請補上更早的截圖，或填原本的買進均價。','warn'));d.append(g)}
      return d}));
    if(keep){const n=[...sums.querySelectorAll('input')].find(x=>x.dataset.need===keep);if(n){n.focus();try{n.setSelectionRange(at,at)}catch(e){}}}
    msg.textContent=out.err.map(x=>md(x.r.date)+' '+x.r.sym+'：'+x.e).join(' ');
  };
  const add=x=>{const r=tradeRow(x,again);rows.push(r);list.append(r.d);return r};found.forEach(add);
  tl.append(tg);tg.onchange=again;more.onclick=()=>{const r=add({});r.on.checked=true;r.open();det.open=true;r.d.querySelector('.grid select').focus()};no.onclick=()=>{box.replaceChildren();$('d_msg').textContent=''};
  ok.onclick=()=>{
    const L=chosen(),err=rewrite(()=>{const o=replay(L,need,tg.value);stamp(L);return o.err.length?o.err[0].e:o.res.some(x=>x.short)?'還有賣出找不到買進紀錄。':''});
    if(err){msg.textContent=err;return}
    const open=new Set(positions().map(p=>p.key)),codes=[...new Set(L.map(r=>keyOf(r.sym)))],hold=codes.filter(c=>open.has(c)).length;
    box.replaceChildren();$('d_msg').textContent='已加入 '+L.length+' 筆成交：'+hold+' 檔持有中，'+(codes.length-hold)+' 檔已結束。可以到「持有中」和「已結束」查看。';redo();
  };
  bar.append(ok,more,no);det.append(el('summary','每一筆成交（'+found.length+'）'),list);det.open=found.some(x=>!x.ok)||found.length<7;
  box.replaceChildren(el('p','找到 '+found.length+' 筆成交。請對照截圖核對，再按加入。','mut'),...notes,sums,tl,det,msg,bar);again();
}
/* 這筆是不是現沖：截圖有寫，或同一天同一檔現貨有買有賣（稅額是一般稅率的除外） */
const isDay=(x,all)=>!!x.dt||x.kid==='cash'&&all.some(y=>y.kid==='cash'&&y.code===x.code&&y.date===x.date&&y.side===-x.side)&&!all.some(y=>y.code===x.code&&y.date===x.date&&y.tax>0&&!isEtf(y.code)&&Math.abs(y.tax-y.qty*y.price*S.taxS/100)<=1.5);
/* 逐頁和券商損益核對。notes 是要顯示的說明，flips 是有幾頁要換成另一種折扣方式才對得上 */
function checkPages(pages,got){
  const notes=[];let back=0,sample='',flips=0;
  pages.forEach(l=>{
    setRatio(l);fillPrice(l);const f=pageFit(l),n=l[0].shot+1;
    if(!f){if(l[0].total!=null)notes.push(el('div','第 '+n+' 張：買進和賣出湊不起來，沒辦法和券商損益 '+sgn(l[0].total)+' 元核對，請檢查股名、股數或有沒有漏掉。','warn'));return}
    if(!gapOk(f.gap,l)){notes.push(el('div','第 '+n+' 張：券商損益 '+sgn(l[0].total)+' 元，照截圖算是 '+sgn(l[0].total+f.gap)+' 元，請檢查有沒有讀錯或漏掉。','warn'));return}
    l.forEach(x=>{x.ok=true;x.total1=true});
    if(f.flip){flips++;const d=Math.round(f.mine-l[0].total-f.gap);back+=d;sample=sample||'例如第 '+n+' 張，券商是 '+sgn(l[0].total)+' 元，這裡是 '+sgn(f.mine)+' 元。'}
  });
  if(flips)notes.unshift(el('div',(notes.length?'':'數字都讀對了。')+'和券商合計差 '+money(Math.abs(back))+' 元，原因是手續費的折扣方式不同。'+sample+'到「設定」把「手續費怎麼折」改成'+(S.rebate==='1'?'逐筆折扣':'單月退佣')+'，就會和券商一樣。','note'));
  return {notes,flips};
}
async function tradeShots(files){
  const say=t=>$('d_msg').textContent=t,list=[...files];if(!list.length)return;$('d_out').replaceChildren();$('d_pick').disabled=true;
  try{
    say('準備行情資料…');await shotReady();
    let i=0;OCR.say=m=>{const p=Math.round((m.progress||0)*100);say(m.status==='recognizing text'?'辨識第 '+(i+1)+' / '+list.length+' 張… '+p+'%':'第一次使用要下載辨識工具（約 5 MB）…')};
    const got=[];
    for(;i<list.length;i++){
      say('辨識第 '+(i+1)+' / '+list.length+' 張…');
      /* 每讀一次就把出現的日期的最高最低價準備好，再核對 */
      const read=await readShot(list[i],tradesIn,pickTrade,async r=>dayRange(r.map(x=>x.date).filter(Boolean)));
      /* 不同截圖重複拍到的同一筆只留一次；同一張圖裡重複的是真的兩筆 */
      read.forEach(x=>{x.shot=i;if(!got.some(y=>y.shot!==i&&!y.used&&y.code===x.code&&y.date===x.date&&y.side===x.side&&y.qty===x.qty&&y.price===x.price&&y.fee===x.fee&&(y.used=true)))got.push(x)});got.forEach(y=>delete y.used);
    }
    /* 整頁損益和券商相同，代表這一頁的日期以外的數字都對 */
    const pages=[...new Set(got.map(x=>x.shot))].map(i=>got.filter(x=>x.shot===i));let {notes,flips}=checkPages(pages,got);
    say(got.length?'':'沒有認出成交紀錄。請確認截圖有日期、股名或代號、買賣別、股數和成交價，也可以在下面自己填。');
    const diff=costCheck(got.map(x=>({...x,sym:x.code,day:isDay(x,got)})),pages);
    if(flips&&!diff.some(x=>x.k==='rebate'))diff.unshift({k:'rebate',name:'手續費怎麼折',v:S.rebate==='1'?'0':'1',why:S.rebate==='1'?'截圖的損益是用折扣後的手續費算的':'截圖的損益是用全額手續費算的，換成單月退佣才會一樣'});
    tradeReview(got,notes);if(diff.length)costDialog(diff,()=>tradeReview(got,checkPages(pages,got).notes));
  }catch(e){console.error(e);say(shotError(e))}
  finally{OCR.say=null;$('d_pick').disabled=false;$('d_file').value=''}
}
$('d_pick').onclick=()=>$('d_file').click();
$('d_file').onchange=e=>tradeShots(e.target.files);
