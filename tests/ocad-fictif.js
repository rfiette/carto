// Fabrique un petit fichier OCAD 2018 fictif, géoréférencé en Lambert-93 (aucune vraie carte dans le dépôt).
// objets : { sym, type: 1 point | 2 ligne | 3 surface, pts: [[est, nord], …] } en mètres depuis (x0, y0)
function ocadFictif(objets, { x0 = 652000, y0 = 6862000, echelle = 10000, geo = true, version = 2018 } = {}) {
  const corps = objets.map(o => {
    const b = Buffer.alloc(56 + o.pts.length * 8);
    b.writeInt32LE(o.sym, 0); b.writeUInt8(o.type, 4); b.writeInt32LE(o.pts.length, 44);
    o.pts.forEach(([x, y], i) => { const u = v => Math.round((v * 100000) / echelle) << 8; b.writeInt32LE(u(x), 56 + i * 8); b.writeInt32LE(u(y), 60 + i * 8); });
    return b;
  });
  const param = Buffer.from(`\tm${echelle}\tg50\tr${geo ? 1 : 0}\tx${geo ? x0 : 0}\ty${geo ? y0 : 0}\ta0\td1000\ti7009\te${geo ? 2154 : 0}\0`);
  const blocs = Math.ceil(objets.length / 256), T = 4 + 256 * 40, debut = 60, chaines = debut + blocs * T, posParam = chaines + 4 + 256 * 16;
  const index = Buffer.alloc(posParam - debut);
  let pos = posParam + param.length;
  corps.forEach((c, i) => {
    const e = Math.floor(i / 256) * T + 4 + (i % 256) * 40;
    index.writeInt32LE(pos, e + 16); index.writeInt32LE(c.length, e + 20); index.writeInt32LE(objets[i].sym, e + 24);
    index.writeUInt8(objets[i].type, e + 28); index.writeUInt8(objets[i].statut ?? 1, e + 30);
    pos += c.length;
  });
  for (let b = 0; b + 1 < blocs; b++) index.writeInt32LE(debut + (b + 1) * T, b * T);
  const s = chaines - debut; index.writeInt32LE(posParam, s + 4); index.writeInt32LE(param.length, s + 8); index.writeInt32LE(1039, s + 12);
  const tete = Buffer.alloc(debut);
  tete.writeUInt16LE(0x0cad, 0); tete.writeInt16LE(version, 4); tete.writeInt32LE(debut, 12); tete.writeInt32LE(chaines, 32);
  return Buffer.concat([tete, index, param, ...corps]);
}
module.exports = { ocadFictif };
