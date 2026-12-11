// Gera src/tema-escuro.css: as cores do modo escuro da Vacuum Center (azul-marinho, letras claras
// e o azul da marca). Lê as classes de cor usadas nas telas (bg-white, text-steel-700, border-heat-200…)
// e cria a versão escura de cada uma, valendo só quando a página tem a classe "tema-escuro".
// Roda sozinho no início de cada compilação (plugin no vite.config.ts), então telas novas
// já saem com o tema escuro certo.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const AZUL = [63, 96, 187];        // azul Vacuum Center (heat-500)
const STATUS = { red: [239, 68, 68], amber: [245, 158, 11], emerald: [16, 185, 129], green: [34, 197, 94], sky: [14, 165, 233], blue: [59, 130, 246], orange: [249, 115, 22], yellow: [234, 179, 8] };
const TEXTO_STATUS = { red: [252, 165, 165], amber: [252, 211, 77], emerald: [110, 231, 183], green: [134, 239, 172], sky: [125, 211, 252], blue: [147, 197, 253], orange: [253, 186, 116], yellow: [253, 224, 71] };
const CINZA = new Set(['steel', 'slate', 'gray', 'zinc', 'neutral']);

/** Cor escura para uma classe: [r,g,b,alpha] ou null (mantém a original). */
function cor(prop, fam, tom) {
  const n = Number(tom ?? 0);
  if (prop === 'bg') {
    if (fam === 'white') return [18, 27, 53, 1];
    if (CINZA.has(fam)) return ({ 50: [11, 18, 38], 100: [24, 35, 64], 200: [31, 43, 74], 300: [46, 59, 94], 400: [59, 74, 112], 500: [84, 100, 140], 600: [52, 66, 102], 700: [49, 73, 155], 800: AZUL, 900: [14, 22, 48], 950: [6, 11, 26] })[n]?.concat(1) ?? null;
    if (fam === 'heat') return n <= 300 ? [...AZUL, ({ 50: 0.12, 100: 0.18, 200: 0.28, 300: 0.45 })[n]] : ({ 400: [119, 154, 238], 500: AZUL, 600: [49, 73, 155], 700: [41, 61, 129], 800: [35, 51, 104], 900: [23, 37, 77] })[n]?.concat(1) ?? null;
    if (STATUS[fam] && n <= 200) return [...STATUS[fam], ({ 50: 0.12, 100: 0.18, 200: 0.28 })[n]];
    return null;
  }
  if (prop === 'text' || prop === 'placeholder') {
    if (CINZA.has(fam)) return ({ 950: [248, 250, 255], 900: [238, 242, 251], 800: [228, 233, 244], 700: [214, 222, 236], 600: [188, 199, 218], 500: [154, 168, 193], 400: [130, 145, 173], 300: [107, 122, 152], 200: [195, 205, 224], 100: [220, 227, 239], 50: [238, 242, 251] })[n]?.concat(1) ?? null;
    if (fam === 'heat') return n <= 300 ? [194, 212, 255, 1] : [154, 184, 250, 1];
    if (TEXTO_STATUS[fam] && n >= 600) return [...TEXTO_STATUS[fam], 1];
    return null;
  }
  // bordas, divisórias, anéis
  if (fam === 'white') return [36, 48, 79, 1];
  if (CINZA.has(fam)) return n <= 200 ? [36, 48, 79, 1] : n === 300 ? [52, 67, 106, 1] : [72, 88, 128, 1];
  if (fam === 'heat') return n <= 300 ? [...AZUL, 0.4] : [...AZUL, 1];
  if (STATUS[fam] && n >= 100 && n <= 300) return [...STATUS[fam], 0.4];
  return null;
}

const PROPS = {
  bg: (c) => `background-color:${c}`,
  text: (c) => `color:${c}`,
  placeholder: (c) => `color:${c}`,
  border: (c) => `border-color:${c}`, 'border-t': (c) => `border-top-color:${c}`, 'border-b': (c) => `border-bottom-color:${c}`,
  'border-l': (c) => `border-left-color:${c}`, 'border-r': (c) => `border-right-color:${c}`,
  'border-x': (c) => `border-left-color:${c};border-right-color:${c}`, 'border-y': (c) => `border-top-color:${c};border-bottom-color:${c}`,
  divide: (c) => `border-color:${c}`,
  ring: (c) => `--tw-ring-color:${c}`,
  outline: (c) => `outline-color:${c}`,
};
const PSEUDO = { hover: ':hover', focus: ':focus', 'focus-visible': ':focus-visible', 'focus-within': ':focus-within', active: ':active', disabled: ':disabled', first: ':first-child', last: ':last-child', odd: ':nth-child(odd)', even: ':nth-child(even)', checked: ':checked' };
const MIDIA = { sm: 640, md: 768, lg: 1024, xl: 1280 };

const RE = /(?<![\w-])((?:[a-z-]+:)*)(bg|text|placeholder|border(?:-[tblrxy])?|divide|ring|outline)-(white|black|steel|slate|gray|zinc|neutral|heat|red|amber|emerald|green|sky|blue|orange|yellow)(?:-(\d{2,3}))?(?:\/(\d{1,3}))?(?![\w-])/g;
const esc = (s) => s.replace(/[:/.[\]]/g, (m) => '\\' + m);

function arquivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.(tsx?|jsx?)$/.test(n) ? [p] : [];
  });
}

export function gerarTemaEscuro(raiz) {
  const classes = new Set();
  for (const f of arquivos(join(raiz, 'src'))) for (const m of readFileSync(f, 'utf8').matchAll(RE)) classes.add(m[0]);
  const regras = []; const porMidia = {};
  for (const cls of [...classes].sort()) {
    const m = [...cls.matchAll(RE)][0];
    const variantes = m[1] ? m[1].split(':').filter(Boolean) : [];
    const prop = m[2]; const fam = m[3]; const tom = m[4]; const opac = m[5] ? Number(m[5]) / 100 : 1;
    if (prop === 'placeholder' && !tom) continue;
    if (fam === 'white' && opac <= 0.3) continue;   // brilho leve sobre fundo escuro: continua igual
    const c = cor(prop.startsWith('border') ? 'border' : prop, fam, tom);
    if (!c) continue;
    const css = `rgba(${c[0]},${c[1]},${c[2]},${+(c[3] * opac).toFixed(3)})`;
    let sel = '.' + esc(cls); let pre = '.tema-escuro '; let midia = null; let ok = true;
    for (const v of variantes) {
      if (PSEUDO[v]) sel += PSEUDO[v];
      else if (v === 'group-hover') pre = '.tema-escuro .group:hover ';
      else if (v === 'placeholder') sel += '::placeholder';
      else if (MIDIA[v]) midia = MIDIA[v];
      else ok = false;   // variante desconhecida: deixa como está
    }
    if (!ok) continue;
    if (prop === 'placeholder') sel += '::placeholder';
    if (prop === 'divide') sel += ' > :not([hidden]) ~ :not([hidden])';
    const regra = `${pre}${sel}{${PROPS[prop](css)}}`;
    if (midia) (porMidia[midia] ??= []).push(regra); else regras.push(regra);
  }
  const midias = Object.entries(porMidia).sort((a, b) => a[0] - b[0]).map(([w, r]) => `@media (min-width:${w}px){${r.join('\n')}}`);
  const saida = `/* Gerado por temaEscuro.mjs (não editar à mão). Modo escuro Vacuum Center. */\n${regras.join('\n')}\n${midias.join('\n')}\n`;
  writeFileSync(join(raiz, 'src', 'tema-escuro.css'), saida);
  return classes.size;
}

/** Plugin do Vite: gera o CSS no início da compilação e quando um arquivo muda (modo dev). */
export function temaEscuroPlugin(raiz) {
  return {
    name: 'tema-escuro',
    buildStart() { gerarTemaEscuro(raiz); },
    handleHotUpdate({ file }) { if (/[\\/]src[\\/].*\.(tsx?|jsx?)$/.test(file)) gerarTemaEscuro(raiz); },
  };
}
