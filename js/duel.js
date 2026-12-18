// Duel : deux coureurs face à face sur le même circuit.
// Écart tout au long du circuit (graphique), gains et pertes par tronçon, écart en direct pendant le replay.
// Chargé après circuit.js.

'use strict';

const duel={a:null,b:null};   // identifiants des deux coureurs
let vueBas='inter';           // onglet du panneau du bas : 'inter' ou 'duel'
let duelEtaitActif=false,modeAvantDuel=null;

const duelActif=()=>vueBas==='duel'&&!document.getElementById('inter').hidden&&duel.a!==null&&duel.b!==null;
// Coureur affiché sur la carte : coché, et pendant un duel, seulement les deux adversaires
const estAffiche=c=>c.visible&&dansCategorie(c)&&(!duelActif()||c.id===duel.a||c.id===duel.b);
const coureurParId=id=>coureurs.find(c=>c.id===id);
const duelPossible=c=>c.avecTemps&&!circuit.score&&circuit.postes.length>=2&&c.passages&&c.passages.length===circuit.postes.length&&c.passages.every(p=>p&&p.t!=null);

// ── PROGRESSION SUR LE CIRCUIT ──────────────────────────────────────────
// p = k + f : tronçon k (du poste k au poste k+1), fraction f de la distance parcourue sur ce tronçon.

function progression(c,t){
  const pa=c.passages,n=pa.length-1;
  if(t<=pa[0].t)return 0;
  if(t>=pa[n].t)return n;
  let k=0;while(k<n-1&&pa[k+1].t<=t)k++;
  const d=position(c,t).d,d0=pa[k].d,d1=pa[k+1].d;
  return k+(d1>d0?Math.min(1,Math.max(0,(d-d0)/(d1-d0))):0);
}
// Instant (absolu) où le coureur atteint la progression p
function instantProgression(c,p){
  const pa=c.passages,n=pa.length-1;
  if(p<=0)return pa[0].t;
  if(p>=n)return pa[n].t;
  const k=Math.floor(p),d=pa[k].d+(p-k)*(pa[k+1].d-pa[k].d);
  let lo=pa[k].i,hi=pa[k+1].i;
  while(hi-lo>1){const m=(lo+hi)>>1;if(c.pts[m].d<d)lo=m;else hi=m;}
  const A=c.pts[lo],B=c.pts[hi],r=B.d>A.d?Math.min(1,Math.max(0,(d-A.d)/(B.d-A.d))):0;
  return A.t+(B.t-A.t)*r;
}
// Écart à la progression p : > 0 si A est devant (B y passe plus tard, à départ égal)
const ecart=(A,B,p)=>(instantProgression(B,p)-B.passages[0].t)-(instantProgression(A,p)-A.passages[0].t);
const fmtEcart=ms=>{const s=Math.round(Math.abs(ms)/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const nomTroncon=k=>etiquette(k)+'–'+etiquette(k+1);
function phraseEcart(A,B,e){
  return Math.abs(e)<500?'à égalité':(e>0?A.nom:B.nom)+' devant de '+fmtEcart(e);
}

// ── ONGLETS ET ÉTAT ─────────────────────────────────────────────────────

function setVueBas(v){
  vueBas=v;
  document.getElementById('onglet-inter').setAttribute('aria-selected',String(v==='inter'));
  document.getElementById('onglet-duel').setAttribute('aria-selected',String(v==='duel'));
  document.getElementById('outils-inter').hidden=v!=='inter';
  document.getElementById('outils-duel').hidden=v!=='duel';
  document.getElementById('inter-table').hidden=v!=='inter';
  document.getElementById('duel-vue').hidden=v!=='duel';
  renderDuel();
  majDuelEtat();
}

// Entrée et sortie du duel : départ groupé, seuls les deux coureurs sur la carte
function majDuelEtat(){
  const actif=duelActif();
  if(actif!==duelEtaitActif){
    duelEtaitActif=actif;
    if(actif){modeAvantDuel=mode;if(mode!=='groupe')setMode('groupe');}
    else if(modeAvantDuel&&modeAvantDuel!==mode)setMode(modeAvantDuel);
  }
  majVisibilite();
  dessiner();
}

function choisirDuel(cote,id){
  duel[cote]=+id;
  if(duel.a===duel.b){ // même coureur des deux côtés : on échange
    const autre=[...document.getElementById(cote==='a'?'duel-b':'duel-a').options].map(o=>+o.value).find(v=>v!==duel[cote]);
    duel[cote==='a'?'b':'a']=autre??null;
  }
  renderDuel();majDuelEtat();
}
function inverserDuel(){[duel.a,duel.b]=[duel.b,duel.a];renderDuel();majDuelEtat();}

// ── RENDU ───────────────────────────────────────────────────────────────

function renderDuel(){
  const n=circuit.postes.length-1;
  const candidats=coureurs.filter(c=>duelPossible(c)&&dansCategorie(c))
    .sort((x,y)=>(x.passages[n].t-x.passages[0].t)-(y.passages[n].t-y.passages[0].t));
  const ids=candidats.map(c=>c.id);
  // Par défaut : les deux meilleurs
  if(!ids.includes(duel.a))duel.a=ids.find(i=>i!==duel.b)??null;
  if(!ids.includes(duel.b)||duel.b===duel.a)duel.b=ids.find(i=>i!==duel.a)??null;
  const options=sel=>candidats.map(c=>'<option value="'+c.id+'"'+(c.id===sel?' selected':'')+'>'+esc(c.nom)+'</option>').join('');
  document.getElementById('duel-a').innerHTML=options(duel.a);
  document.getElementById('duel-b').innerHTML=options(duel.b);

  const vue=document.getElementById('duel-vue'),resume=document.getElementById('duel-resume');
  const A=coureurParId(duel.a),B=coureurParId(duel.b);
  if(n<1||!A||!B){
    const exclus=coureurs.filter(c=>c.passages&&!duelPossible(c)).map(c=>c.nom);
    resume.textContent=n<1?'Placez ou importez un circuit pour comparer deux coureurs.':
      circuit.score?'Pas de duel pour une course au score : les postes ne sont pas pris dans le même ordre.':
      'Il faut deux coureurs avec tous les postes pointés pour un duel.'+(exclus.length?' Postes manquants : '+exclus.join(', ')+'.':'');
    vue.classList.add('duel-vide');
    document.getElementById('duel-graphe').innerHTML='';
    document.getElementById('duel-table').innerHTML='';
    majVisibilite();
    return;
  }
  vue.classList.remove('duel-vide');
  document.getElementById('duel-pastille-a').style.background=A.couleur;
  document.getElementById('duel-pastille-b').style.background=B.couleur;

  // Tronçons
  const lignes=[];
  for(let k=0;k<n;k++){
    const tA=A.passages[k+1].t-A.passages[k].t,tB=B.passages[k+1].t-B.passages[k].t;
    lignes.push({k,tA,tB,dA:A.passages[k+1].d-A.passages[k].d,dB:B.passages[k+1].d-B.passages[k].d,gain:tB-tA});
  }
  const total=ecart(A,B,n),gagnesA=lignes.filter(l=>l.gain>0).length,gagnesB=lignes.filter(l=>l.gain<0).length;
  const dA=A.passages[n].d-A.passages[0].d,dB=B.passages[n].d-B.passages[0].d;
  const devant=total>=0?A:B,derriere=total>=0?B:A;
  resume.innerHTML='<strong>'+(Math.abs(total)<500?esc(A.nom)+' et '+esc(B.nom)+' à égalité':esc(devant.nom)+' bat '+esc(derriere.nom)+' de '+fmtEcart(total))+'</strong>'+
    '<span>'+esc(A.nom)+' plus rapide sur '+gagnesA+' tronçon'+(gagnesA>1?'s':'')+', '+esc(B.nom)+' sur '+gagnesB+'. '+
    'Itinéraires : '+fmtDist(dA)+' contre '+fmtDist(dB)+'.</span>'+
    '<span class="duel-live" id="duel-live"></span>';

  // Tableau des tronçons, barres de gain centrées
  const maxGain=Math.max(1,...lignes.map(l=>Math.abs(l.gain)));
  const barre=g=>{
    const w=(Math.abs(g)/maxGain*100).toFixed(1)+'%';
    return '<div class="db" aria-hidden="true"><div class="db-g">'+(g>0?'<i style="width:'+w+';background:'+esc(A.couleur)+'"></i>':'')+'</div>'+
      '<div class="db-d">'+(g<0?'<i style="width:'+w+';background:'+esc(B.couleur)+'"></i>':'')+'</div></div>';
  };
  let h='<thead><tr><th scope="col">Tronçon</th><th scope="col">'+esc(A.nom)+'</th><th scope="col">'+esc(B.nom)+'</th>'+
    '<th scope="col" class="db-tete"><div><span>← '+esc(A.nom)+' gagne</span><span>'+esc(B.nom)+' gagne →</span></div></th></tr></thead><tbody>';
  for(const l of lignes){
    const vainqueur=l.gain>0?A:l.gain<0?B:null;
    h+='<tr class="'+(tronconSel===l.k+1?'sel':'')+'" onclick="choisirTroncon('+(l.k+1)+')" title="Comparer les itinéraires de ce tronçon">'+
      '<th scope="row">'+nomTroncon(l.k)+'</th>'+
      '<td'+(l.gain>0?' class="mieux"':'')+'>'+fmtDuree(l.tA)+'<small>'+fmtDist(l.dA)+'</small></td>'+
      '<td'+(l.gain<0?' class="mieux"':'')+'>'+fmtDuree(l.tB)+'<small>'+fmtDist(l.dB)+'</small></td>'+
      '<td class="db-cel">'+barre(l.gain)+'<span class="db-val" title="'+(vainqueur?esc(vainqueur.nom)+' gagne '+fmtEcart(l.gain):'égalité')+'">'+(vainqueur?fmtEcart(l.gain):'=')+'</span></td></tr>';
  }
  h+='</tbody><tfoot><tr><th scope="row">Total</th><td'+(total>0?' class="mieux"':'')+'>'+fmtDuree(A.passages[n].t-A.passages[0].t)+'<small>'+fmtDist(dA)+'</small></td>'+
    '<td'+(total<0?' class="mieux"':'')+'>'+fmtDuree(B.passages[n].t-B.passages[0].t)+'<small>'+fmtDist(dB)+'</small></td>'+
    '<td class="db-cel"><span class="db-val">'+(Math.abs(total)<500?'=':(total>0?A:B).nom+' '+fmtEcart(total))+'</span></td></tr></tfoot>';
  document.getElementById('duel-table').innerHTML=h;

  dessinerGraphe(A,B,n);
  majVisibilite();
  majDuelLive();
}

// ── GRAPHIQUE DE L'ÉCART ────────────────────────────────────────────────

const NS='http://www.w3.org/2000/svg';
let graphe=null; // géométrie du dernier graphique (survol, curseur)

function dessinerGraphe(A,B,n){
  const el=document.getElementById('duel-graphe');
  const W=Math.max(260,el.clientWidth||600),H=200,m={g:50,d:12,h:12,b:26};
  const N=Math.max(120,n*80),serie=[];
  for(let i=0;i<=N;i++){const p=n*i/N;serie.push([p,ecart(A,B,p)/1000]);}
  const vals=serie.map(s=>s[1]),mx=Math.max(0,...vals),mn=Math.min(0,...vals);
  const pas=[5,10,15,20,30,60,120,300,600,1200].find(s=>Math.max(mx,-mn)/s<=3)||1800;
  const haut=Math.max(pas,Math.ceil(mx/pas)*pas),bas=Math.min(-pas,Math.floor(mn/pas)*pas);
  const x=p=>m.g+(W-m.g-m.d)*p/n,y=v=>m.h+(H-m.h-m.b)*(haut-v)/(haut-bas);
  const fmtS=s=>(s>0?'+':s<0?'−':'')+fmtEcart(s*1000);
  let s='<svg class="dg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Écart entre '+esc(A.nom)+' et '+esc(B.nom)+' tout au long du circuit">';
  s+='<defs><clipPath id="dg-haut"><rect x="0" y="0" width="'+W+'" height="'+y(0)+'"/></clipPath><clipPath id="dg-bas"><rect x="0" y="'+y(0)+'" width="'+W+'" height="'+(H-y(0))+'"/></clipPath></defs>';
  for(let v=bas;v<=haut;v+=pas){
    if(v!==0)s+='<line class="dg-grille" x1="'+m.g+'" x2="'+(W-m.d)+'" y1="'+y(v)+'" y2="'+y(v)+'"/>';
    s+='<text class="dg-axe" x="'+(m.g-6)+'" y="'+(y(v)+4)+'" text-anchor="end">'+fmtS(v)+'</text>';
  }
  for(let k=0;k<=n;k++){
    s+='<line class="dg-poste" x1="'+x(k)+'" x2="'+x(k)+'" y1="'+m.h+'" y2="'+(H-m.b)+'"/>';
    s+='<text class="dg-axe" x="'+x(k)+'" y="'+(H-8)+'" text-anchor="middle">'+etiquette(k)+'</text>';
  }
  const ligne=serie.map(([p,v],i)=>(i?'L':'M')+x(p).toFixed(1)+','+y(v).toFixed(1)).join('');
  const aire=ligne+'L'+x(n)+','+y(0)+'L'+x(0)+','+y(0)+'Z';
  s+='<path d="'+aire+'" fill="'+esc(A.couleur)+'" fill-opacity=".2" clip-path="url(#dg-haut)"/>';
  s+='<path d="'+aire+'" fill="'+esc(B.couleur)+'" fill-opacity=".2" clip-path="url(#dg-bas)"/>';
  s+='<line class="dg-zero" x1="'+m.g+'" x2="'+(W-m.d)+'" y1="'+y(0)+'" y2="'+y(0)+'"/>';
  s+='<path class="dg-ligne" d="'+ligne+'"/>';
  // Légende dans le graphique : de quel côté est chaque coureur
  s+='<rect x="'+(m.g+8)+'" y="'+(m.h+4)+'" width="10" height="10" rx="2" fill="'+esc(A.couleur)+'"/><text class="dg-leg" x="'+(m.g+24)+'" y="'+(m.h+13)+'">'+esc(A.nom)+' devant</text>';
  s+='<rect x="'+(m.g+8)+'" y="'+(H-m.b-16)+'" width="10" height="10" rx="2" fill="'+esc(B.couleur)+'"/><text class="dg-leg" x="'+(m.g+24)+'" y="'+(H-m.b-7)+'">'+esc(B.nom)+' devant</text>';
  s+='<line class="dg-curseur" id="dg-curseur" y1="'+m.h+'" y2="'+(H-m.b)+'" visibility="hidden"/>';
  s+='<line class="dg-survol" id="dg-survol" y1="'+m.h+'" y2="'+(H-m.b)+'" visibility="hidden"/><circle class="dg-point" id="dg-point" r="4" visibility="hidden"/>';
  s+='<rect class="dg-zone" x="'+m.g+'" y="0" width="'+(W-m.g-m.d)+'" height="'+H+'"/></svg>';
  s+='<div class="dg-bulle" id="dg-bulle" hidden></div>';
  el.innerHTML=s;
  graphe={A,B,n,x,y,m,W};

  const zone=el.querySelector('.dg-zone'),bulle=el.querySelector('#dg-bulle');
  const pDe=e=>{const r=zone.getBoundingClientRect();return Math.max(0,Math.min(n,(e.clientX-r.left)/r.width*n));};
  zone.addEventListener('pointermove',e=>{
    const p=pDe(e),v=ecart(A,B,p),px=x(p);
    for(const id of ['dg-survol','dg-point'])el.querySelector('#'+id).setAttribute('visibility','visible');
    el.querySelector('#dg-survol').setAttribute('x1',px);el.querySelector('#dg-survol').setAttribute('x2',px);
    el.querySelector('#dg-point').setAttribute('cx',px);el.querySelector('#dg-point').setAttribute('cy',y(v/1000));
    const k=Math.min(n-1,Math.floor(p));
    bulle.innerHTML='<b>'+nomTroncon(k)+'</b> · '+Math.round((p-k)*100)+' %<br>'+esc(phraseEcart(A,B,v))+'<small>Cliquez pour y aller dans le replay</small>';
    bulle.hidden=false;
    const bx=px+12+bulle.offsetWidth>W?px-12-bulle.offsetWidth:px+12;
    bulle.style.left=bx+'px';bulle.style.top=Math.max(0,y(v/1000)-30)+'px';
  });
  zone.addEventListener('pointerleave',()=>{
    bulle.hidden=true;
    for(const id of ['dg-survol','dg-point'])el.querySelector('#'+id).setAttribute('visibility','hidden');
  });
  zone.addEventListener('click',e=>allerA((instantProgression(A,pDe(e))-A.passages[0].t)/1000));
}

// Écart en direct : là où se trouve le moins avancé des deux, combien de temps l'autre y est passé avant
function majDuelLive(){
  if(!duelActif()||!graphe)return;
  const {A,B,n,x}=graphe,live=document.getElementById('duel-live'),cur=document.getElementById('dg-curseur');
  if(!live||!cur||!A.passages||!B.passages)return;
  const pA=progression(A,A.passages[0].t+T),pB=progression(B,B.passages[0].t+T),p=Math.min(pA,pB);
  cur.setAttribute('x1',x(p));cur.setAttribute('x2',x(p));
  cur.setAttribute('visibility',T>0?'visible':'hidden');
  live.textContent=T<=0?'Lancez le replay pour suivre l\'écart en direct.':
    p>=n?'Arrivée : '+phraseEcart(A,B,ecart(A,B,n))+'.':
    'Tronçon '+nomTroncon(Math.floor(p))+' : '+phraseEcart(A,B,ecart(A,B,p))+'.';
}

new ResizeObserver(()=>{if(vueBas==='duel'&&graphe&&!document.getElementById('inter').hidden)dessinerGraphe(graphe.A,graphe.B,graphe.n);majDuelLive();})
  .observe(document.getElementById('duel-graphe'));
