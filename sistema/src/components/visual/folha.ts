/**
 * Folha de plástico formada a vácuo, desenhada na placa de vídeo (WebGL 2, sem biblioteca).
 * A folha amolece (laranja), estufa e é puxada sobre os moldes; depois esfria no azul da marca.
 * A grade impressa é a mesma que se usa em termoformagem para ver onde o plástico esticou.
 * Só desenha enquanto algo se move: parada, não gasta bateria.
 */
export interface Molde { x: number; y: number; w: number; h: number; altura: number; quente?: boolean }
/** Altura (px) e calor (0 a 1) da folha num ponto do quadro. */
export type Relevo = (x: number, y: number) => [altura: number, calor: number];

/** Cavidade de blister: caixa de cantos redondos, com parede inclinada e topo plano. */
export function relevoDeMoldes(moldes: Molde[], raio = 20, parede = 18): Relevo {
  return (x, y) => {
    let h = 0, q = 0;
    for (const m of moldes) {
      const dx = Math.abs(x - m.x) - m.w / 2 + raio, dy = Math.abs(y - m.y) - m.h / 2 + raio;
      const d = Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - raio;
      const t = Math.min(Math.max(-d / parede, 0), 1), s = t * t * (3 - 2 * t);
      if (m.altura * s > h) h = m.altura * s;
      if (m.quente) q = Math.max(q, Math.min(Math.max(1 - d / 26, 0), 1));
    }
    return [h, q];
  };
}

const VERT = `#version 300 es
in vec2 p; in vec4 a; in vec4 b;
uniform vec2 tam; uniform float m, bolha, dedoF; uniform vec2 dedo;
out vec2 vP; out vec2 vI; out float vH; out float vQ;
void main(){
  vec4 r = mix(a, b, m);
  vec2 c = p / tam * 2. - 1.;
  float cx = max(1. - c.x*c.x, 0.), cy = max(1. - c.y*c.y, 0.);
  float h = r.x + bolha * cx * cy;
  vec2 i = r.yz + bolha * vec2(-4.*c.x/tam.x*cy, -4.*c.y/tam.y*cx);
  vec2 d = (p - dedo) / 85.; float g = dedoF * exp(-dot(d,d));
  h -= g; i += g * 2. * d / 85.;
  vP = p; vI = i; vH = h; vQ = r.w;
  gl_Position = vec4(p.x/tam.x*2.-1., 1.-(p.y - h*.85)/tam.y*2., -c.y*.4, 1.);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vP; in vec2 vI; in float vH; in float vQ;
uniform float calor, passo; out vec4 cor;
void main(){
  vec3 n = normalize(vec3(-vI.x*1.3, -vI.y*1.3, 1.));
  vec3 luz = normalize(vec3(-.55, -.7, .62));
  float alto = clamp(vH / 34., 0., 1.);
  float dif = max(dot(n, luz), 0.) * mix(.86, 1.2, alto);
  float br = pow(max(dot(n, normalize(luz + vec3(0.,.25,1.))), 0.), 46.);
  float estica = 1. - n.z;
  vec3 fundo = vec3(.006,.05,.25), claro = vec3(.20,.44,1.);
  vec3 frio = mix(fundo, claro, clamp(dif*dif*1.05, 0., 1.)) + estica*vec3(.10,.20,.34);
  vec3 q1 = vec3(.62,.13,.02), q2 = vec3(1.,.50,.13);
  vec3 quente = mix(q1, q2, clamp(dif*dif*1.1, 0., 1.)) + estica*vec3(.25,.16,.04);
  vec3 c = mix(frio, quente, clamp(max(vQ, calor), 0., 1.));
  vec2 g = vP / passo; vec2 w = fwidth(g)*1.1;
  vec2 l = smoothstep(w, vec2(0.), abs(fract(g-.5)-.5));
  c += max(l.x, l.y) * (.10 + .22*estica);
  c += br * .42;
  cor = vec4(c, 1.);
}`;

export interface Folha { formar: (r: Relevo, animar?: boolean) => void; dedo: (x: number, y: number, forca: number) => void; medir: () => void; fechar: () => void }

const suave = (t: number) => { const x = Math.min(Math.max(t, 0), 1); return x * x * (3 - 2 * x); };

export function montarFolha(tela: HTMLCanvasElement): Folha | null {
  const gl = tela.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const prog = gl.createProgram()!;
  for (const [tipo, fonte] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(tipo)!;
    gl.shaderSource(s, fonte); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const U = { tam: u('tam'), m: u('m'), bolha: u('bolha'), dedo: u('dedo'), dedoF: u('dedoF'), calor: u('calor'), passo: u('passo') };
  const bufs = { p: gl.createBuffer(), a: gl.createBuffer(), b: gl.createBuffer(), i: gl.createBuffer() };
  const ligar = (nome: 'p' | 'a' | 'b', n: number) => {
    const loc = gl.getAttribLocation(prog, nome);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufs[nome]); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
  };
  ligar('p', 2); ligar('a', 4); ligar('b', 4);

  const calmo = window.matchMedia('(prefers-reduced-motion: reduce)');
  const FOLGA = 70;
  let L = 0, A = 0, col = 0, lin = 0, qtd = 0;
  let atual = new Float32Array(), alvo = new Float32Array();
  let relevo: Relevo = () => [0, 0];
  let inicio = -1, quadro = 0, morto = false;
  const dedo = { x: 0, y: 0, f: 0, alvo: 0 };

  function amostrar(r: Relevo): Float32Array {
    const v = new Float32Array(col * lin * 4), sx = L / (col - 1), sy = (A + 2 * FOLGA) / (lin - 1);
    for (let j = 0, k = 0; j < lin; j++) for (let i = 0; i < col; i++, k += 4) { const [h, q] = r(i * sx, j * sy - FOLGA); v[k] = h; v[k + 3] = q; }
    for (let j = 0; j < lin; j++) for (let i = 0; i < col; i++) {
      const k = (j * col + i) * 4, e = (j * col + Math.max(i - 1, 0)) * 4, d = (j * col + Math.min(i + 1, col - 1)) * 4;
      const c = (Math.max(j - 1, 0) * col + i) * 4, b = (Math.min(j + 1, lin - 1) * col + i) * 4;
      v[k + 1] = (v[d] - v[e]) / (2 * sx); v[k + 2] = (v[b] - v[c]) / (2 * sy);
    }
    return v;
  }
  function enviar() {
    gl!.bindBuffer(gl!.ARRAY_BUFFER, bufs.a); gl!.bufferData(gl!.ARRAY_BUFFER, atual, gl!.STATIC_DRAW);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, bufs.b); gl!.bufferData(gl!.ARRAY_BUFFER, alvo, gl!.STATIC_DRAW);
  }
  function medir() {
    const r = tela.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (r.width < 2 || r.height < 2 || (Math.round(r.width) === L && Math.round(r.height) === A)) return;
    L = Math.round(r.width); A = Math.round(r.height);
    tela.width = L * dpr; tela.height = A * dpr; gl!.viewport(0, 0, tela.width, tela.height);
    col = Math.min(Math.max(Math.round(L / 2.6), 90), 400); lin = Math.min(Math.max(Math.round((A + 2 * FOLGA) / 2.8), 70), 330);
    const p = new Float32Array(col * lin * 2), idx = new Uint32Array((col - 1) * (lin - 1) * 6);
    for (let j = 0, k = 0; j < lin; j++) for (let i = 0; i < col; i++) { p[k++] = (i / (col - 1)) * L; p[k++] = (j / (lin - 1)) * (A + 2 * FOLGA) - FOLGA; }
    for (let j = 0, k = 0; j < lin - 1; j++) for (let i = 0; i < col - 1; i++) { const o = j * col + i; idx.set([o, o + 1, o + col, o + 1, o + col + 1, o + col], k); k += 6; }
    qtd = idx.length;
    gl!.bindBuffer(gl!.ARRAY_BUFFER, bufs.p); gl!.bufferData(gl!.ARRAY_BUFFER, p, gl!.STATIC_DRAW);
    gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, bufs.i); gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, idx, gl!.STATIC_DRAW);
    alvo = amostrar(relevo);
    atual = inicio >= 0 ? new Float32Array(alvo.length) : alvo;
    enviar(); pedir();
  }
  function desenhar(agora: number) {
    quadro = 0;
    if (morto || !qtd) return;
    const t = inicio < 0 ? 1 : (agora - inicio) / 2100;   // esquenta, estufa, puxa e esfria
    const puxa = suave((t - 0.3) / 0.24);
    dedo.f += (dedo.alvo - dedo.f) * 0.16;
    if (Math.abs(dedo.alvo - dedo.f) < 0.05) dedo.f = dedo.alvo;
    gl!.uniform2f(U.tam, L, A); gl!.uniform1f(U.passo, L < 520 ? 18 : 24);
    gl!.uniform1f(U.m, t >= 1 ? 1 : puxa);
    gl!.uniform1f(U.bolha, t >= 1 ? 0 : 52 * suave(t / 0.3) * (1 - puxa));
    gl!.uniform1f(U.calor, t >= 1 ? 0 : suave(t / 0.24) * (1 - suave((t - 0.5) / 0.5)));
    gl!.uniform2f(U.dedo, dedo.x, dedo.y); gl!.uniform1f(U.dedoF, dedo.f);
    gl!.clearColor(0.012, 0.085, 0.36, 1); gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    gl!.drawElements(gl!.TRIANGLES, qtd, gl!.UNSIGNED_INT, 0);
    if (inicio >= 0 && t >= 1) { inicio = -1; atual = alvo; enviar(); }
    if (inicio >= 0 || dedo.f !== dedo.alvo) pedir();
  }
  function pedir() { if (!quadro && !morto) quadro = requestAnimationFrame(desenhar); }

  const olho = new ResizeObserver(medir); olho.observe(tela);
  const perdeu = (e: Event) => { e.preventDefault(); morto = true; tela.style.visibility = 'hidden'; };
  tela.addEventListener('webglcontextlost', perdeu);
  medir();
  return {
    formar(r, animar = true) {
      relevo = r;
      if (!col) return;
      if (animar && !calmo.matches) {
        atual = inicio < 0 && atual.length === alvo.length ? alvo : atual;
        inicio = performance.now();
      } else inicio = -1;
      alvo = amostrar(r);
      if (inicio < 0) atual = alvo;
      enviar(); pedir();
    },
    dedo(x, y, forca) { if (calmo.matches) return; dedo.x = x; dedo.y = y; dedo.alvo = forca; pedir(); },
    medir,
    fechar() { morto = true; cancelAnimationFrame(quadro); olho.disconnect(); tela.removeEventListener('webglcontextlost', perdeu); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
