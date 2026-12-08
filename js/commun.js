// Configuration, sécurité (échappement HTML), départements, ligues et état partagé.
const DATA_URL="./data/",MINI_URL="./miniatures/";
// ── ADMIN ── Saisie / suppression des courses (bouton « Admin », « Saisir une course » dans les fiches).
// Désactivé pour le moment : passer à true pour le réactiver. L'affichage des courses n'est pas concerné.
const ADMIN_ACTIF=false;
if(ADMIN_ACTIF){
  document.body.classList.add('admin-actif');
  const gsi=document.createElement('script');gsi.src='https://accounts.google.com/gsi/client';gsi.async=true;document.head.appendChild(gsi);
}
// ── SÉCURITÉ : échapper tout texte venant des données (CSV FFCO, Google Sheets) avant de l'insérer en HTML
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// Argument JS sûr dans un attribut onclick="f(...)"
function jsArg(v){return esc(JSON.stringify(String(v??'')));}
// N'accepter que les liens http(s) (bloque javascript:, data:, …)
function safeUrl(u){u=String(u||'').trim();return /^https?:\/\//i.test(u)?esc(u):'';}
const DEPTS=["01","02","03","04","05","06","07","08","09","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30","31","32","33","34","35","36","37","38","39","40","41","42","43","44","45","46","47","48","49","50","51","52","53","54","55","56","57","58","59","60","61","62","63","64","65","66","67","68","69","70","71","72","73","74","75","76","77","78","79","80","81","82","83","84","85","86","87","88","89","90","91","92","93","94","95","97","98"];
const NDEPT={"01":"Ain","02":"Aisne","03":"Allier","04":"Alpes-de-Hte-Pr.","05":"Hautes-Alpes","06":"Alpes-Maritimes","07":"Ardèche","08":"Ardennes","09":"Ariège","10":"Aube","11":"Aude","12":"Aveyron","13":"Bouches-du-Rhône","14":"Calvados","15":"Cantal","16":"Charente","17":"Charente-Maritime","18":"Cher","19":"Corrèze","20":"Corse","21":"Côte-d'Or","22":"Côtes-d'Armor","23":"Creuse","24":"Dordogne","25":"Doubs","26":"Drôme","27":"Eure","28":"Eure-et-Loir","29":"Finistère","30":"Gard","31":"Haute-Garonne","32":"Gers","33":"Gironde","34":"Hérault","35":"Ille-et-Vilaine","36":"Indre","37":"Indre-et-Loire","38":"Isère","39":"Jura","40":"Landes","41":"Loir-et-Cher","42":"Loire","43":"Haute-Loire","44":"Loire-Atlantique","45":"Loiret","46":"Lot","47":"Lot-et-Garonne","48":"Lozère","49":"Maine-et-Loire","50":"Manche","51":"Marne","52":"Haute-Marne","53":"Mayenne","54":"Meurthe-et-Moselle","55":"Meuse","56":"Morbihan","57":"Moselle","58":"Nièvre","59":"Nord","60":"Oise","61":"Orne","62":"Pas-de-Calais","63":"Puy-de-Dôme","64":"Pyrénées-Atl.","65":"Hautes-Pyrénées","66":"Pyrénées-Or.","67":"Bas-Rhin","68":"Haut-Rhin","69":"Rhône","70":"Haute-Saône","71":"Saône-et-Loire","72":"Sarthe","73":"Savoie","74":"Haute-Savoie","75":"Paris","76":"Seine-Maritime","77":"Seine-et-Marne","78":"Yvelines","79":"Deux-Sèvres","80":"Somme","81":"Tarn","82":"Tarn-et-Garonne","83":"Var","84":"Vaucluse","85":"Vendée","86":"Vienne","87":"Haute-Vienne","88":"Vosges","89":"Yonne","90":"Terr. de Belfort","91":"Essonne","92":"Hauts-de-Seine","93":"Seine-St-Denis","94":"Val-de-Marne","95":"Val-d'Oise","97":"DOM-TOM","98":"Collectivités"};


// Texte dans lequel cherchent la recherche de la carte, du tableau et de l'admin (calculé une fois par carte)
function texteRecherche(p){
  return p._txt||(p._txt=[p.nom,p.commune,p.cartographes,p.numero,p._dept,NDEPT[p._dept],p.annee].filter(Boolean).join(' ').toLowerCase());
}

// ── CLAVIER ──
// Éléments cliquables qui ne sont pas des boutons (lignes de tableau, listes…) : role="button" + tabindex,
// activables avec Entrée ou Espace
document.addEventListener('keydown',e=>{
  const el=e.target;
  if((e.key==='Enter'||e.key===' ')&&el.matches&&el.matches('[role="button"]')&&!/^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)){
    e.preventDefault();el.click();
  }
});
// Échap ferme ce qui est ouvert, du plus « proche » au plus général
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(document.getElementById('sugg').classList.contains('open')){hideSuggestions();document.getElementById('search').focus();return;}
  if(document.querySelector('.msdrop-panel.open')){document.querySelectorAll('.msdrop-panel.open').forEach(p=>{p.classList.remove('open');p.previousElementSibling?.classList.remove('open');});return;}
  if(document.getElementById('admin-overlay').classList.contains('open')){fermerAdmin();return;}
  if(document.getElementById('modal').classList.contains('open')){fermerModal();return;}
  if(document.getElementById('sidebar').classList.contains('open')){toggleSidebar(false);return;}
  map.closePopup();
});

// ── LIGUES ───────────────────────────────────────────────────────────────────
const LIGUES = {
  "AR": {"nom": "Auvergne-Rhône-Alpes", "depts": ["01","03","07","15","26","38","42","43","63","69","73","74"]},
  "BF": {"nom": "Bourgogne-Franche-Comté", "depts": ["21","25","39","58","70","71","89","90"]},
  "BR": {"nom": "Bretagne", "depts": ["22","29","35","56"]},
  "CE": {"nom": "Centre-Val de Loire", "depts": ["18","28","36","37","41","45"]},
  "CO": {"nom": "Corse", "depts": ["20"]},
  "GE": {"nom": "Grand Est", "depts": ["08","10","51","52","54","55","57","67","68","88"]},
  "HF": {"nom": "Hauts-de-France", "depts": ["02","59","60","62","80"]},
  "IF": {"nom": "Île de France", "depts": ["75","77","78","91","92","93","94","95"]},
  "NA": {"nom": "Nouvelle-Aquitaine", "depts": ["16","17","19","23","24","33","40","47","64","79","86","87"]},
  "NC": {"nom": "Calédonienne", "depts": ["98"]},
  "NM": {"nom": "Normandie", "depts": ["14","27","50","61","76"]},
  "OC": {"nom": "Occitanie", "depts": ["09","11","12","30","31","32","34","46","48","65","66","81","82"]},
  "OM": {"nom": "Outre Mer", "depts": ["97"]},
  "PL": {"nom": "Pays de la Loire", "depts": ["44","49","53","72","85"]},
  "PZ": {"nom": "Provence-Alpes-Côte d'Azur", "depts": ["04","05","06","13","83","84"]}
};
const DEPT_LIGUE = {};
Object.entries(LIGUES).forEach(([code,l])=>{l.depts.forEach(d=>{if(!DEPT_LIGUE[d])DEPT_LIGUE[d]=[];DEPT_LIGUE[d].push(code);});});

function majLigues(){
  const items=[...new Set(Object.entries(LIGUES).map(([code,l])=>code+' — '+l.nom))].sort();
  items.push('AU — Autres');
  initDrop('drop-ligue-sb',items,()=>filtrer());
  updateDropLabel('drop-ligue-sb');
}

function matchLigue(dept){
  const sel=DS['drop-ligue-sb'];
  if(!sel||sel.size===0)return true;
  const ld=DEPT_LIGUE[dept]||[];
  for(const s of sel){
    const code=s.split(' — ')[0];
    if(code==='AU'){if(ld.length===0)return true;}
    else if(ld.includes(code))return true;
  }
  return false;
}

// ── ÉTAT ──
let cartes=[],filtrees=[],activeL=null,layerMap={},geoLayer=null;
let uidSeq=0; // _uid = clé interne unique (id_ffco n'est pas unique dans les données FFCO)
let showAct=true,showObs=false,obsCharges=false;
let filtresSpe=new Set();
let specialites=new Set(),echelles=new Set(),cartographes=new Set(),niveaux=new Set(),annees=new Set();
let sortCol='nom',sortDir=1;
let currentTab='tableau';
let _tableauData=[];
