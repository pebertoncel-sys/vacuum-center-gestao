// Gerador de QR code sem dependências (modo byte, correção M, versões 1 a 40).
// Baseado no algoritmo de referência de Project Nayuki (licença MIT). Saída em SVG nítido em qualquer tamanho.

const ECC_M = { bits: 0, perBlock: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  blocks: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49] };

const bit = (x, i) => ((x >>> i) & 1) !== 0;
function rawModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
  return r;
}
const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_M.perBlock[ver] * ECC_M.blocks[ver];

function gfMul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 0xff; }
function rsDivisor(degree) {
  const r = new Array(degree).fill(0); r[degree - 1] = 1; let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= gfMul(c, f); }); }
  return r;
}

/** Devolve a matriz do QR (true = módulo escuro). */
export function qrMatriz(texto, mascaraFixa = null) {
  const bytes = [...new TextEncoder().encode(texto)];
  let ver = 1;
  for (; ver <= 40; ver++) {
    const cc = ver <= 9 ? 8 : 16;
    if (4 + cc + bytes.length * 8 <= dataCodewords(ver) * 8) break;
  }
  if (ver > 40) throw new Error('Texto longo demais para um QR code.');
  // Bits de dados
  const bb = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bb.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, ver <= 9 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  const cap = dataCodewords(ver) * 8;
  put(0, Math.min(4, cap - bb.length)); put(0, (8 - (bb.length % 8)) % 8);
  for (let p = 0xec; bb.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const data = []; for (let i = 0; i < bb.length; i += 8) data.push(parseInt(bb.slice(i, i + 8).join(''), 2));
  // Correção de erros e entrelaçamento
  const nb = ECC_M.blocks[ver], el = ECC_M.perBlock[ver], raw = Math.floor(rawModules(ver) / 8);
  const curtos = nb - (raw % nb), lenCurto = Math.floor(raw / nb), div = rsDivisor(el);
  const blocos = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = data.slice(k, k + lenCurto - el + (i < curtos ? 0 : 1)); k += d.length;
    const e = rsRemainder(d, div); if (i < curtos) d.push(0); blocos.push(d.concat(e));
  }
  const final = [];
  for (let i = 0; i < blocos[0].length; i++) blocos.forEach((b, j) => { if (i !== lenCurto - el || j >= curtos) final.push(b[i]); });

  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fun = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, v) => { mod[y][x] = v; fun[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (x, y) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy; if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2, step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    const pos = [6]; for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
    pos.forEach((a, i) => pos.forEach((b, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(a + dx, b + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
  }
  const formato = (mask) => {
    const d = (ECC_M.bits << 3) | mask; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
    set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i));
    set(8, size - 8, true);
  };
  formato(0);
  if (ver >= 7) {
    let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) { const v = bit(b, i), a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, v); set(c, a, v); }
  }
  // Dados em zigue-zague
  for (let right = size - 1, i = 0; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (!fun[y][x] && i < final.length * 8) { mod[y][x] = bit(final[i >>> 3], 7 - (i & 7)); i++; }
    }
  }
  // Máscara com menor penalidade
  const masks = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0];
  const aplicar = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fun[y][x] && masks[m](x, y)) mod[y][x] = !mod[y][x]; };
  let melhor = 0, menor = Infinity;
  if (mascaraFixa !== null) { menor = -1; melhor = mascaraFixa; }
  for (let m = 0; m < 8 && menor !== -1; m++) { aplicar(m); formato(m); const p = penalidade(mod, size); if (p < menor) { menor = p; melhor = m; } aplicar(m); }
  aplicar(melhor); formato(melhor);
  return mod;
}

function penalidade(m, n) {
  let p = 0;
  const linha = (get) => {
    for (let a = 0; a < n; a++) {
      let run = 1;
      for (let b = 1; b <= n; b++) {
        if (b < n && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) p += run - 2; run = 1; }
      }
      const s = Array.from({ length: n }, (_, b) => (get(a, b) ? '1' : '0')).join('');
      for (const pad of ['00001011101', '10111010000']) for (let k = s.indexOf(pad); k !== -1; k = s.indexOf(pad, k + 1)) p += 40;
    }
  };
  linha((a, b) => m[a][b]); linha((a, b) => m[b][a]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
  let escuros = 0; m.forEach((r) => r.forEach((c) => { if (c) escuros++; }));
  const total = n * n; p += (Math.ceil(Math.abs(escuros * 20 - total * 10) / total) - 1) * 10;
  return p;
}

/** QR em SVG (margem de 4 módulos, como pede a norma). */
export function qrSvg(texto, { margem = 4, cor = '#000', fundo = '#fff' } = {}) {
  const m = qrMatriz(texto), n = m.length, t = n + margem * 2;
  let d = '';
  m.forEach((r, y) => r.forEach((c, x) => { if (c) d += `M${x + margem},${y + margem}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${fundo}"/><path d="${d}" fill="${cor}"/></svg>`;
}

/** QR em texto para o terminal (2 linhas por caractere). */
export function qrTerminal(texto) {
  const m = qrMatriz(texto), n = m.length, q = 2, get = (x, y) => x >= 0 && y >= 0 && x < n && y < n && m[y][x];
  let s = '';
  for (let y = -q; y < n + q; y += 2) {
    for (let x = -q; x < n + q; x++) { const a = get(x, y), b = get(x, y + 1); s += a && b ? ' ' : a ? '▄' : b ? '▀' : '█'; }
    s += '\n';
  }
  return s;
}
