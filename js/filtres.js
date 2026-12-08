// Filtres du menu de gauche, listes déroulantes multi-choix, recherche, tiroir mobile.
// ── DROPDOWN ENGINE ──────────────────────────────────────────────────────────
const DS={};
function initDrop(id,items,cb,desc){
  if(!DS[id])DS[id]=new Set();
  const list=document.getElementById(id+'-list');if(!list)return;
  let sorted=[...items].filter(Boolean).sort();if(desc)sorted=sorted.reverse();
  list._items=sorted;list._cb=cb;
  renderDropList(id,'');updateDropLabel(id);
}
function renderDropList(id,q){
  const list=document.getElementById(id+'-list');if(!list)return;
  const f=q?list._items.filter(v=>v.toLowerCase().includes(q.toLowerCase())):list._items;
  const html=[];
  f.forEach(v=>{
    const chk=DS[id]&&DS[id].has(v)?'checked':'';
    const safe=v.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
    const cbId='cb-'+id+'-'+v.length+'_'+Math.abs(v.split('').reduce((a,c)=>a+c.charCodeAt(0),0));
    html.push('<div class="msdrop-item"><input type="checkbox" id="'+cbId+'" data-dropid="'+id+'" value="'+safe+'" '+chk+' onchange="onDCEvt(this)"><label for="'+cbId+'">'+esc(v)+'</label></div>');
  });
  list.innerHTML=html.join('');
}
function filterDropItems(id,q){renderDropList(id,q);}
function onDCEvt(cb){
  const id=cb.getAttribute('data-dropid');
  onDC(id,cb);
}
function onDC(id,cb){
  if(!DS[id])DS[id]=new Set();
  cb.checked?DS[id].add(cb.value):DS[id].delete(cb.value);
  updateDropLabel(id);
  const list=document.getElementById(id+'-list');if(list&&list._cb)list._cb();
}
function updateDropLabel(id){
  const n=DS[id]?DS[id].size:0;
  const defLbl={'drop-ligue-mt':'Toutes (ligues)','drop-dept-mt':'Tous (dpts)','drop-spe-mt':'Spécialités','drop-ech-mt':'Échelles','drop-niv-mt':'Niveaux','drop-carto-mt':'Cartographes','drop-annee-mt':'Années'}[id]||'Tous';
  const lbl=document.getElementById(id+'-label');if(lbl)lbl.textContent=n?n+' sél.':defLbl;
  const cnt=document.getElementById(id+'-count');if(cnt)cnt.textContent=n+' sél.';
  const btn=document.querySelector('#'+id+'>.msdrop-btn');if(btn)btn.classList.toggle('sel',n>0);
}
function clearDrop(id){
  DS[id]=new Set();renderDropList(id,'');updateDropLabel(id);
  const list=document.getElementById(id+'-list');if(list&&list._cb)list._cb();
}
function toggleDrop(id){
  const panel=document.getElementById(id+'-panel');if(!panel)return;
  const wasOpen=panel.classList.contains('open');
  document.querySelectorAll('.msdrop-panel.open').forEach(p=>{p.classList.remove('open');p.previousElementSibling?.classList.remove('open');});
  if(!wasOpen){panel.classList.add('open');panel.previousElementSibling?.classList.add('open');setTimeout(()=>{const i=panel.querySelector('input[type=text]');if(i)i.focus();},50);}
}
function matchDrop(id,value){
  const sel=DS[id];if(!sel||sel.size===0)return true;
  if(!value)return false;
  const vals=value.split(/[,;]/).map(v=>v.trim());
  for(const s of sel){if(vals.some(v=>v===s))return true;}
  return false;
}
document.addEventListener('click',e=>{
  if(!e.target.closest('.msdrop')&&!e.target.closest('#f-carto-search'))
    document.querySelectorAll('.msdrop-panel.open').forEach(p=>{p.classList.remove('open');p.previousElementSibling?.classList.remove('open');});
});

// ── FILTRES ──────────────────────────────────────────────────────────────────
function majFiltresDyn(){
  document.getElementById('p-spe').innerHTML=[...specialites].sort().map(s=>
    '<button class="pill'+(filtresSpe.has(s)?' aa':'')+'" data-spe="'+esc(s)+'" onclick="toggleSpe(this)">'+esc(s)+'</button>'
  ).join('');
  majSelect('f-ech',new Set([...echelles].filter(Boolean).sort((a,b)=>(parseInt(a.split('/')[1])||0)-(parseInt(b.split('/')[1])||0))));
  majSelect('f-carto',cartographes);
  majSelectDept();
  majLigues();
  initDrop('drop-ligue-mt', [...Object.entries(LIGUES).map(([c,l])=>c+' — '+l.nom).sort(), 'AU — Autres'], ()=>renderTableau());
  initDrop('drop-dept-mt', new Set(DEPTS.map(d=>d+' — '+(NDEPT[d]||d))), ()=>renderTableau());
  initDrop('drop-spe-mt',specialites,()=>renderTableau());
  initDrop('drop-ech-mt',[...echelles].filter(Boolean).sort((a,b)=>(parseInt(a.split('/')[1])||0)-(parseInt(b.split('/')[1])||0)),()=>renderTableau());
  initDrop('drop-niv-mt',niveaux,()=>renderTableau());
  initDrop('drop-carto-mt',cartographes,()=>renderTableau());
  initDrop('drop-annee-mt',annees,()=>renderTableau(),true);
}

function majSelectDept(){
  const sel=document.getElementById('f-dept');if(!sel)return;
  const prev=new Set([...sel.selectedOptions].map(o=>o.value));
  sel.innerHTML=DEPTS.map(d=>{
    const safe=(d+' — '+(NDEPT[d]||d)).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
    return '<option value="'+d+'"'+(prev.has(d)?' selected':'')+'>'+safe+'</option>';
  }).join('');
}
function majSelect(id,items){
  const sel=document.getElementById(id);if(!sel)return;
  const prev=new Set([...sel.selectedOptions].map(o=>o.value));
  sel.innerHTML=[...items].filter(Boolean).sort().map(v=>{
    const safe=v.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
    return '<option value="'+safe+'"'+(prev.has(v)?' selected':'')+'>'+esc(v)+'</option>';
  }).join('');
}

function filtrerSelectOptions(selectId,q){
  const sel=document.getElementById(selectId);if(!sel)return;
  const lq=q.toLowerCase();
  [...sel.options].forEach(o=>{
    const h=(o.value+' '+o.textContent).toLowerCase();
    o.style.display=(!lq||h.includes(lq))?'':'none';
  });
}

function toggleSpe(btn){
  const val=btn.getAttribute('data-spe');
  filtresSpe.has(val)?filtresSpe.delete(val):filtresSpe.add(val);
  document.querySelectorAll('#p-spe .pill').forEach(p=>p.className='pill'+(filtresSpe.has(p.getAttribute('data-spe'))?' aa':''));
  filtrer();
}

function getSelectedValues(id){const sel=document.getElementById(id);if(!sel)return new Set();return new Set([...sel.selectedOptions].map(o=>o.value));}
function matchSelect(id,value){const sel=getSelectedValues(id);if(sel.size===0)return true;if(!value)return false;const vals=value.split(/[,;]/).map(v=>v.trim());for(const s of sel){if(vals.some(v=>v===s))return true;}return false;}

function getFiltrees(){
  const q=document.getElementById('search').value.toLowerCase().trim();
  const selDepts=getSelectedValues('f-dept');
  return cartes.filter(f=>{
    const p=f.properties;
    if(p.obsolete&&!showObs)return false;
    if(!p.obsolete&&!showAct)return false;
    if(selDepts.size>0&&!selDepts.has(p._dept))return false;
    if(!matchLigue(p._dept))return false;
    if(filtresSpe.size>0&&!filtresSpe.has(p.specialite))return false;
    if(!matchSelect('f-ech',p.echelle))return false;
    if(!matchSelect('f-carto',p.cartographes))return false;
    if(q&&!texteRecherche(p).includes(q))return false;
    return true;
  });
}

// Regroupe les appels pendant la frappe (évite de tout recalculer à chaque lettre)
const _timers={};
function differer(cle,fn,ms=180){clearTimeout(_timers[cle]);_timers[cle]=setTimeout(fn,ms);}
function filtrerDiffere(){differer('carte',filtrer);}

function filtrer(){
  clearTimeout(_timers.carte);
  filtrees=getFiltrees();
  if(showObs)creerCalquesObs();
  // Ne toucher qu'aux polygones dont la visibilité change
  if(geoLayer){
    const vis=new Set(filtrees.map(f=>f.properties._uid));
    eachCarteLayer(l=>{
      const v=vis.has(l.feature.properties._uid);
      if(l._vis===v)return;
      const el=l.getElement?.();if(!el)return;
      l._vis=v;el.style.display=v?'':'none';
    });
  }
  document.getElementById('rcnt').textContent=filtrees.length;
  document.getElementById('rcnt-mob').textContent=filtrees.length;
  renderSuggestions();
  // Si le modal tableau/stats est ouvert, le rafraîchir
  if(document.getElementById('modal').classList.contains('open')){
    if(currentTab==='tableau') renderTableau();
    else if(currentTab==='courses') renderCoursesTab();
    else renderStats();
  }
}

// Liste des cartes trouvées, affichée sous le champ de recherche
function renderSuggestions(){
  const box=document.getElementById('sugg'),inp=document.getElementById('search');
  if(!inp.value.trim()||(document.activeElement!==inp&&!box.contains(document.activeElement))){hideSuggestions();return;}
  const MAX=50;
  box.innerHTML=filtrees.length?filtrees.slice(0,MAX).map(f=>{
    const p=f.properties;
    return '<div class="sugg-item'+(p.obsolete?' obs':'')+'" role="button" tabindex="0" data-id="'+esc(p._uid)+'">'+
      '<div class="sugg-name">'+esc(p.nom||p.id_ffco)+'</div>'+
      '<div class="sugg-meta">'+(p._dept?'<span class="tag td">'+esc(p._dept)+'</span>':'')+(p.obsolete?'<span class="tag to">obs.</span>':'')+(p.echelle?'<span class="tag te">'+esc(p.echelle)+'</span>':'')+(p.annee?'<span class="tag te">'+esc(p.annee)+'</span>':'')+'</div></div>';
  }).join('')+(filtrees.length>MAX?'<div class="sugg-more">+'+(filtrees.length-MAX)+' autres — affinez la recherche</div>':'')
  :'<div class="sugg-more">Aucune carte trouvée</div>';
  box.classList.add('open');
}
// Tiroir des filtres (mobile)
function toggleSidebar(open){
  const sb=document.getElementById('sidebar');
  if(open===undefined)open=!sb.classList.contains('open');
  sb.classList.toggle('open',open);
  document.getElementById('sb-backdrop').classList.toggle('open',open);
  document.getElementById('btn-filtres').classList.toggle('active',open);
  if(!open)document.getElementById('search').blur();
}
function hideSuggestions(){document.getElementById('sugg').classList.remove('open');}
function choisirSuggestion(it){hideSuggestions();toggleSidebar(false);selectZoom(it.dataset.id);}
// Souris : mousedown (avant que le champ perde le focus)
document.getElementById('sugg').addEventListener('mousedown',e=>{
  const it=e.target.closest('.sugg-item');if(!it)return;
  e.preventDefault();choisirSuggestion(it);
});
// Clavier : Entrée/Espace sur un résultat (clic généré, sans souris : detail === 0)
document.getElementById('sugg').addEventListener('click',e=>{
  const it=e.target.closest('.sugg-item');if(it&&e.detail===0)choisirSuggestion(it);
});
// Flèches : du champ vers la liste et dans la liste
document.getElementById('search').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){const first=document.querySelector('#sugg.open .sugg-item');if(first){e.preventDefault();first.focus();}}
});
document.getElementById('sugg').addEventListener('keydown',e=>{
  const it=e.target.closest('.sugg-item');if(!it)return;
  if(e.key==='ArrowDown'){e.preventDefault();(it.nextElementSibling?.matches('.sugg-item')?it.nextElementSibling:it).focus();}
  if(e.key==='ArrowUp'){e.preventDefault();const prev=it.previousElementSibling;(prev?.matches('.sugg-item')?prev:document.getElementById('search')).focus();}
});
// Ne fermer la liste que si le focus quitte à la fois le champ et la liste
const _dansRecherche=el=>el&&(el.id==='search'||el.closest?.('#sugg'));
document.getElementById('search').addEventListener('blur',e=>{if(!_dansRecherche(e.relatedTarget))hideSuggestions();});
document.getElementById('sugg').addEventListener('focusout',e=>{if(!_dansRecherche(e.relatedTarget))hideSuggestions();});

function toggleStatut(type,btn){
  if(type==='act'){showAct=!showAct;btn.className='pill'+(showAct?' ag':'');}
  else{showObs=!showObs;btn.className='pill'+(showObs?' ao':'');if(showObs&&!obsCharges)chargerObs();}
  filtrer();
}

function reset(){
  document.getElementById('search').value='';
  document.getElementById('f-dept').value='';
  document.getElementById('f-carto-search').value='';
  filtresSpe.clear();
  document.querySelectorAll('#p-spe .pill').forEach(p=>p.className='pill');
  ['f-ech','f-carto'].forEach(id=>{const sel=document.getElementById(id);if(sel)[...sel.options].forEach(o=>o.selected=false);});
  filtrerSelectOptions('f-carto','');
  const deptSel=document.getElementById('f-dept');if(deptSel)[...deptSel.options].forEach(o=>o.selected=false);
  if(document.getElementById('f-dept-search'))document.getElementById('f-dept-search').value='';
  filtrerSelectOptions('f-dept','');
  clearDrop('drop-ligue-sb');
  filtrer();
}
