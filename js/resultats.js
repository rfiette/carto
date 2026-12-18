// Résultats officiels (IOF XML 3.0, ResultList) : catégories, temps des puces électroniques,
// rattachement des traces GPX aux coureurs, circuits à variations.
// Chargé après circuit.js.

'use strict';

let resultatsIOF=null;   // {evenement, categories:[{nom, circuit, personnes:[…]}]}
let categorieSel=null;   // nom de la catégorie affichée

const STATUTS={OK:'',MissingPunch:'PM',Disqualified:'Disq.',DidNotFinish:'Ab.',OverTime:'H.D.',
  DidNotStart:'N.P.',DidNotEnter:'N.P.',NotCompeting:'H.C.',SportingWithdrawal:'Ab.',Active:'En course',Inactive:'—',Cancelled:'Ann.'};
const libelleStatut=s=>STATUTS[s]??s;
const TITRES_STATUT={MissingPunch:'Poste manquant',Disqualified:'Disqualifié',DidNotFinish:'Abandon',OverTime:'Hors délai',DidNotStart:'Non partant',NotCompeting:'Hors concours'};

// Coureur dans la catégorie affichée (une trace non rattachée reste toujours visible)
const dansCategorie=c=>!categorieSel||!c.resultat||c.resultat.cat===categorieSel;

// ── LECTURE ─────────────────────────────────────────────────────────────

const direct=(el,nom)=>el&&[...el.children].find(e=>e.localName===nom);
const texteDirect=(el,nom)=>{const e=direct(el,nom);return e?e.textContent.trim():'';};

function lireResultats(texte){
  const doc=new DOMParser().parseFromString(texte,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('fichier XML illisible');
  if(doc.documentElement.localName!=='ResultList')throw new Error('ce n\'est pas une liste de résultats IOF XML 3.0 (ResultList)');
  const ev=direct(doc.documentElement,'Event');
  const categories=[];
  for(const cr of doc.getElementsByTagNameNS('*','ClassResult')){
    const nomCat=texteDirect(direct(cr,'Class'),'Name')||'Catégorie '+(categories.length+1);
    const personnes=[];
    for(const pr of cr.children){
      if(pr.localName!=='PersonResult')continue;
      const nm=direct(direct(pr,'Person'),'Name');
      const r=direct(pr,'Result');
      if(!r)continue;
      const dep=Date.parse(texteDirect(r,'StartTime')),arr=Date.parse(texteDirect(r,'FinishTime'));
      const temps=parseFloat(texteDirect(r,'Time'));
      const splits=[...r.children].filter(e=>e.localName==='SplitTime'&&e.getAttribute('status')!=='Additional').map(s=>{
        const t=parseFloat(texteDirect(s,'Time'));
        return {code:texteDirect(s,'ControlCode'),t:isFinite(t)&&isFinite(dep)?dep+t*1000:null};
      });
      personnes.push({
        nom:[texteDirect(nm,'Given'),texteDirect(nm,'Family')].filter(Boolean).join(' ')||'?',
        club:texteDirect(direct(pr,'Organisation'),'Name'),
        cat:nomCat,
        place:parseInt(texteDirect(r,'Position'))||null,
        statut:texteDirect(r,'Status')||'OK',
        temps:isFinite(temps)?temps*1000:null,
        depart:isFinite(dep)?dep:null,
        arrivee:isFinite(arr)?arr:(isFinite(dep)&&isFinite(temps)?dep+temps*1000:null),
        splits
      });
    }
    categories.push({nom:nomCat,circuit:texteDirect(direct(cr,'Course'),'Name'),personnes});
  }
  if(!categories.some(c=>c.personnes.length))throw new Error('aucun résultat individuel dans le fichier');
  return {evenement:texteDirect(ev,'Name'),categories};
}

async function importerResultats(f){
  if(!f)return;
  try{
    resultatsIOF=lireResultats(await f.text());
    apparierResultats();
    // Catégorie affichée : celle qui compte le plus de traces rattachées
    const compte=cat=>coureurs.filter(c=>c.resultat&&c.resultat.cat===cat.nom).length;
    const cat=[...resultatsIOF.categories].sort((a,b)=>compte(b)-compte(a))[0];
    majSelectCategorie();
    choisirCategorie(cat.nom);
    toggleInter(true);
  }catch(e){alert('Résultats non chargés : '+e.message);}
}

function retirerResultats(){
  resultatsIOF=null;categorieSel=null;
  coureurs.forEach(c=>{c.resultat=null;});
  document.getElementById('resultats-info').hidden=true;
  majPassages();majVisibilite();renderListe();
}

// ── RATTACHEMENT DES TRACES AUX COUREURS ────────────────────────────────

const motsNom=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/\.gpx$/,'').split(/[^a-z0-9]+/).filter(m=>m.length>=2&&!/^\d+$/.test(m));
const toutesPersonnes=()=>resultatsIOF?resultatsIOF.categories.flatMap(c=>c.personnes):[];

// Personne dont le nom correspond à la trace : nom complet présent dans le nom de la trace ou du fichier,
// ou mots de la trace tous présents dans un seul nom
function personnePour(c,prises){
  const libres=toutesPersonnes().filter(p=>!prises.has(p));
  for(const source of [c.nom,c.fichier]){
    const mots=new Set(motsNom(source));
    if(!mots.size)continue;
    const complet=libres.filter(p=>{const m=motsNom(p.nom);return m.length&&m.every(x=>mots.has(x));});
    if(complet.length===1)return complet[0];
    const partiel=libres.filter(p=>{const m=new Set(motsNom(p.nom));return [...mots].every(x=>m.has(x));});
    if(partiel.length===1)return partiel[0];
  }
  return null;
}

function apparierResultats(){
  if(!resultatsIOF)return;
  const prises=new Set(coureurs.map(c=>c.resultat).filter(Boolean));
  for(const c of coureurs){
    if(c.resultat)continue;
    const p=personnePour(c,prises);
    if(p){lier(c,p);prises.add(p);}
  }
}
function lier(c,p){
  c.resultat=p;
  if(p){c.nom=p.nom;c.marque.setTooltipContent(esc(p.nom));}
}
function lierResultat(id,val){
  const c=coureurParId(id);if(!c)return;
  const [ci,pi]=String(val).split(':').map(Number);
  const p=val===''?null:resultatsIOF.categories[ci].personnes[pi];
  // Une personne ne peut être rattachée qu'à une trace
  if(p)coureurs.forEach(o=>{if(o!==c&&o.resultat===p)o.resultat=null;});
  c.resultat=null;lier(c,p);
  majPassages();majVisibilite();renderListe();
}

// Ligne « résultat » d'un coureur dans la liste
function htmlResultatCoureur(c){
  if(!resultatsIOF)return '';
  const r=c.resultat;
  const opts=resultatsIOF.categories.map((cat,ci)=>'<optgroup label="'+esc(cat.nom)+'">'+
    cat.personnes.map((p,pi)=>'<option value="'+ci+':'+pi+'"'+(p===r?' selected':'')+'>'+esc(p.nom)+(p.club?' — '+esc(p.club):'')+'</option>').join('')+'</optgroup>').join('');
  const etat=r?(r.statut==='OK'?esc(r.cat)+(r.place?' · place '+r.place:'')+' · '+fmtDuree(r.temps):esc(r.cat)+' · '+esc(TITRES_STATUT[r.statut]||libelleStatut(r.statut))):'Non rattaché aux résultats';
  return '<div class="an-c-res"><span class="an-c-off">'+etat+'</span>'+
    '<select aria-label="Résultat de '+esc(c.nom)+'" onchange="lierResultat('+c.id+',this.value)"><option value="">— Aucun —</option>'+opts+'</select></div>';
}

// ── CATÉGORIES ET CIRCUITS ──────────────────────────────────────────────

function majSelectCategorie(){
  const sel=document.getElementById('sel-categorie');
  sel.innerHTML=resultatsIOF.categories.map(c=>{
    const n=coureurs.filter(x=>x.resultat&&x.resultat.cat===c.nom).length;
    return '<option value="'+esc(c.nom)+'"'+(c.nom===categorieSel?' selected':'')+'>'+esc(c.nom)+' ('+c.personnes.length+(n?', '+n+' trace'+(n>1?'s':''):'')+')</option>';
  }).join('');
  const nb=toutesPersonnes().length,lies=coureurs.filter(c=>c.resultat).length;
  document.getElementById('resultats-resume').textContent=(resultatsIOF.evenement?resultatsIOF.evenement+' · ':'')+
    resultatsIOF.categories.length+' catégorie'+(resultatsIOF.categories.length>1?'s':'')+' · '+nb+' coureur'+(nb>1?'s':'')+' · '+lies+' trace'+(lies>1?'s':'')+' rattachée'+(lies>1?'s':'');
  document.getElementById('resultats-info').hidden=false;
}

// Circuit d'une catégorie : circuit du même nom dans le fichier des circuits,
// sinon départ + postes les plus souvent pointés dans l'ordre + arrivée
function circuitCategorie(cat){
  const imp=circuitsImportes&&circuitsImportes.find(c=>c.nom===cat.circuit);
  if(imp)return {nom:imp.nom,postes:imp.postes.map(p=>({...p}))};
  const freq=new Map();
  for(const p of cat.personnes){
    if(p.statut!=='OK')continue;
    const cle=p.splits.map(s=>s.code).join(',');
    freq.set(cle,(freq.get(cle)||0)+1);
  }
  const cle=[...freq.entries()].sort((a,b)=>b[1]-a[1])[0];
  if(!cle)return {erreur:'aucun coureur classé dans cette catégorie'};
  const codes=cle[0]?cle[0].split(','):[];
  const ctrl=Object.values(controlesIOF);
  const ancien=circuit.postes;
  const dep=ctrl.find(c=>c.type==='Start')||ancien.find(p=>p.type==='depart');
  const arr=ctrl.find(c=>c.type==='Finish')||ancien.find(p=>p.type==='arrivee');
  const inconnus=codes.filter(c=>!controlesIOF[c]);
  if(!dep||!arr||inconnus.length)return {erreur:'position des postes inconnue'+(inconnus.length?' ('+inconnus.slice(0,5).join(', ')+')':'')+' : importez aussi le fichier des circuits (IOF XML)'};
  return {nom:cat.circuit||cat.nom,postes:[
    {type:'depart',code:dep.code,lat:dep.lat,lng:dep.lng},
    ...codes.map(c=>({type:'poste',code:c,lat:controlesIOF[c].lat,lng:controlesIOF[c].lng})),
    {type:'arrivee',code:arr.code,lat:arr.lat,lng:arr.lng}]};
}

function choisirCategorie(nom){
  categorieSel=nom||null;
  const cat=resultatsIOF&&resultatsIOF.categories.find(c=>c.nom===nom);
  const msg=document.getElementById('resultats-message');
  msg.hidden=true;
  if(cat){
    const r=circuitCategorie(cat);
    if(r.postes){
      if(traceEnCours)terminerTrace();
      circuit.nom=r.nom;circuit.postes=r.postes;
    } else {msg.textContent='Circuit non affiché : '+r.erreur+'.';msg.hidden=false;}
  }
  choisirTroncon(null);
  majSelectCategorie();
  majCircuit();majVisibilite();renderListe();
}

// ── PASSAGES TIRÉS DES PUCES ────────────────────────────────────────────
// Les postes du circuit affiché sont cherchés, dans l'ordre, parmi les postes pointés par le coureur.
// Un poste absent de son circuit (variante, papillon) n'est pas un poste manquant : c.horsCircuit[k].

const circuitAvecCodes=()=>circuit.postes.every(p=>p.type!=='poste'||p.code);

function passagesOfficiels(c){
  const r=c.resultat,seq=[{t:r.depart},...r.splits,{t:r.arrivee}],P=circuit.postes,res=[],hors=[];
  let j0=1;
  P.forEach((p,k)=>{
    let j=-1,dansSonCircuit=true;
    if(p.type==='depart')j=0;
    else if(p.type==='arrivee')j=seq.length-1;
    else {
      // Course au score : le poste peut avoir été pointé n'importe quand
      for(let x=circuit.score?1:j0;x<seq.length-1;x++)if(seq[x].code===p.code){j=x;break;}
      if(j<0)dansSonCircuit=false;
    }
    hors[k]=!dansSonCircuit;
    if(j<0||seq[j].t==null){res.push(null);return;}
    const pos=c.avecTemps?position(c,seq[j].t):{i:0,d:0};
    res.push({i:pos.i,t:seq[j].t,d:pos.d,j,officiel:true});
    if(j>0)j0=j+1;
  });
  c.horsCircuit=hors;
  return res;
}
