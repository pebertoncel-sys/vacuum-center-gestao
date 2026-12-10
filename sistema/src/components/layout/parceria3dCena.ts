// @ts-nocheck -- three.js sem pacote de tipos neste projeto (igual à vitrine em portable/)
// Cena 3D de verdade (three.js) da parceria Vacuum Center + SENAI.
// Duas peças maciças com volume, luz e reflexo: a metade da Vacuum Center (com o "VC" em relevo)
// e a metade do SENAI (letras em relevo). Elas chegam dos lados e se encaixam; dá para girar 360°
// com o dedo/mouse e aproximar com pinça/rolagem.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { FontLoader, type Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import fonteUrl from 'three/examples/fonts/helvetiker_bold.typeface.json?url';

const W = 2.1;      // largura de cada metade
const H = 1.7;      // altura
const D = 0.32;     // espessura
const R = 0.28;     // raio dos cantos de fora

/** Retângulo com cantos arredondados só do lado de fora (esquerda ou direita). */
function metadeShape(lado: 'esq' | 'dir') {
  const s = new T.Shape();
  const x0 = 0; const x1 = W; const y0 = -H / 2; const y1 = H / 2;
  if (lado === 'esq') {
    s.moveTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0 + R, y1);
    s.quadraticCurveTo(x0, y1, x0, y1 - R); s.lineTo(x0, y0 + R);
    s.quadraticCurveTo(x0, y0, x0 + R, y0); s.lineTo(x1, y0);
  } else {
    s.moveTo(x0, y0); s.lineTo(x1 - R, y0); s.quadraticCurveTo(x1, y0, x1, y0 + R);
    s.lineTo(x1, y1 - R); s.quadraticCurveTo(x1, y1, x1 - R, y1); s.lineTo(x0, y1); s.lineTo(x0, y0);
  }
  return s;
}

function bloco(lado: 'esq' | 'dir', mat: T.Material) {
  const g = new T.ExtrudeGeometry(metadeShape(lado), { depth: D, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 4, curveSegments: 16 });
  g.translate(lado === 'esq' ? -W : 0, 0, -D / 2);
  const m = new T.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** O "VC" da logo, tirado do próprio arquivo da marca, em relevo. */
async function marcaVC(): Promise<T.Group> {
  const svg = await fetch('/brand/vacuum-center.svg').then((r) => r.text());
  const ate = svg.indexOf('<g>');
  const so = svg.slice(svg.indexOf('<polygon'), ate > 0 ? ate : undefined);
  const dados = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 103">${so}</svg>`);
  const grupo = new T.Group();
  dados.paths.forEach((p, i) => {
    const cor = new T.Color().setStyle(String(p.userData?.style?.fill ?? '#233367'));
    const mat = new T.MeshPhysicalMaterial({ color: cor, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 });
    SVGLoader.createShapes(p).forEach((sh) => {
      const g = new T.ExtrudeGeometry(sh, { depth: 9 + i * 0.4, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 0.8, bevelSegments: 3, curveSegments: 10 });
      const m = new T.Mesh(g, mat); m.castShadow = true;
      grupo.add(m);
    });
  });
  // SVG tem o eixo Y para baixo: vira e centraliza
  grupo.scale.set(1, -1, 1);
  const caixa = new T.Box3().setFromObject(grupo); const c = caixa.getCenter(new T.Vector3()); const tam = caixa.getSize(new T.Vector3());
  const k = 1.05 / tam.x;
  const fora = new T.Group(); grupo.position.set(-c.x, -c.y, 0); fora.add(grupo); fora.scale.set(k, k, k);
  return fora;
}

function texto(font: Font, t: string, tamanho: number, prof: number, mat: T.Material, largMax = W * 0.8) {
  const g = new TextGeometry(t, { font, size: tamanho, depth: prof, curveSegments: 8, bevelEnabled: true, bevelThickness: prof * 0.25, bevelSize: tamanho * 0.025, bevelSegments: 3 });
  g.computeBoundingBox(); const b = g.boundingBox!;
  g.translate(-(b.max.x + b.min.x) / 2, -(b.max.y + b.min.y) / 2, 0);
  const m = new T.Mesh(g, mat); m.castShadow = true;
  const larg = b.max.x - b.min.x;
  if (larg > largMax) { const k = largMax / larg; m.scale.set(k, k, 1); }   // cabe na metade
  return m;
}

export interface Cena3D { destruir: () => void; girar: (ligado: boolean) => void }

export async function criarCena(alvo: HTMLElement): Promise<Cena3D> {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(alvo.clientWidth, alvo.clientHeight);
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  alvo.appendChild(renderer.domElement);
  renderer.domElement.style.touchAction = 'none';

  const cena = new T.Scene();
  const pm = new T.PMREMGenerator(renderer);
  cena.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;

  const cam = new T.PerspectiveCamera(36, alvo.clientWidth / alvo.clientHeight, 0.1, 100);
  const ajustarCamera = () => {
    const a = alvo.clientWidth / Math.max(alvo.clientHeight, 1);
    cam.aspect = a; cam.position.set(0, 0.35, Math.max(6.6, 7.2 / a)); cam.updateProjectionMatrix();
  };
  ajustarCamera();

  const luz = new T.DirectionalLight(0xffffff, 2.2); luz.position.set(3, 5, 6); luz.castShadow = true;
  luz.shadow.mapSize.set(1024, 1024); luz.shadow.camera.left = -5; luz.shadow.camera.right = 5; luz.shadow.camera.top = 5; luz.shadow.camera.bottom = -5; luz.shadow.radius = 6;
  cena.add(luz, new T.HemisphereLight(0xdde6ff, 0x0b1440, 0.6));
  const contra = new T.PointLight(0x6f8dff, 18, 20); contra.position.set(-4, 2, -4); cena.add(contra);

  const chao = new T.Mesh(new T.PlaneGeometry(30, 30), new T.ShadowMaterial({ opacity: 0.35 }));
  chao.rotation.x = -Math.PI / 2; chao.position.y = -H / 2 - 0.55; chao.receiveShadow = true; cena.add(chao);

  // Peças
  const peca = new T.Group(); cena.add(peca);
  const branco = new T.MeshPhysicalMaterial({ color: 0xf4f6fb, metalness: 0.1, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
  const vermelho = new T.MeshPhysicalMaterial({ color: 0xd40012, metalness: 0.15, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  const azul = new T.MeshPhysicalMaterial({ color: 0x233367, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
  const letraBranca = new T.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.2, roughness: 0.22, clearcoat: 1 });
  const cromado = new T.MeshPhysicalMaterial({ color: 0xc9d2e6, metalness: 1, roughness: 0.18 });

  const esq = new T.Group(); const dir = new T.Group();
  esq.add(bloco('esq', branco)); dir.add(bloco('dir', vermelho));
  peca.add(esq, dir);

  // Frisos cromados na junção (o "encaixe" da parceria)
  const friso = new T.Mesh(new T.BoxGeometry(0.035, H * 0.92, D + 0.1), cromado);
  peca.add(friso);

  const font = await new Promise<Font>((ok, falha) => new FontLoader().load(fonteUrl, ok, undefined, falha));
  const frente = D / 2 + 0.04;
  try {
    const vc = await marcaVC(); vc.position.set(-W / 2, 0.22, frente); esq.add(vc);
  } catch { /* sem a marca: fica só o texto */ }
  const tVC = texto(font, 'VACUUM CENTER', 0.16, 0.05, azul); tVC.position.set(-W / 2, -0.5, frente); esq.add(tVC);
  const tS = texto(font, 'SENAI', 0.5, 0.14, letraBranca); tS.position.set(W / 2, 0.02, frente); dir.add(tS);
  // Verso: o nome de cada um, para ver ao girar
  const vVC = texto(font, 'VACUUM CENTER', 0.17, 0.04, azul); vVC.rotation.y = Math.PI; vVC.position.set(-W / 2, 0, -frente); esq.add(vVC);
  const vS = texto(font, 'SENAI', 0.42, 0.08, letraBranca); vS.rotation.y = Math.PI; vS.position.set(W / 2, 0, -frente); dir.add(vS);

  // Controles: girar, aproximar
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.enablePan = false;
  ctl.minDistance = 4.5; ctl.maxDistance = 16; ctl.autoRotate = true; ctl.autoRotateSpeed = 1.6;
  ctl.minPolarAngle = 0.35; ctl.maxPolarAngle = Math.PI / 2 + 0.25;
  let volta = 0;
  ctl.addEventListener('start', () => { ctl.autoRotate = false; window.clearTimeout(volta); });
  ctl.addEventListener('end', () => { volta = window.setTimeout(() => { ctl.autoRotate = true; }, 4000); });

  // Chegada: cada metade vem do seu lado, girando, e as duas se encaixam
  const t0 = performance.now();
  const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (x: number) => 1 - Math.pow(1 - x, 3);
  let raf = 0; let parado = false;
  const quadro = (t: number) => {
    raf = requestAnimationFrame(quadro);
    if (parado) return;
    const p = reduzir ? 1 : Math.min((t - t0) / 1400, 1); const e = ease(p);
    esq.position.x = -(1 - e) * 4; esq.rotation.y = -(1 - e) * 1.4; esq.position.z = (1 - e) * 1.2;
    dir.position.x = (1 - e) * 4; dir.rotation.y = (1 - e) * 1.4; dir.position.z = (1 - e) * 1.2;
    friso.scale.y = e; friso.visible = p > 0.85;
    peca.position.y = Math.sin(t / 900) * 0.06;   // flutua de leve
    ctl.update();
    renderer.render(cena, cam);
  };
  raf = requestAnimationFrame(quadro);

  const redimensionar = () => { renderer.setSize(alvo.clientWidth, alvo.clientHeight); ajustarCamera(); };
  const ro = new ResizeObserver(redimensionar); ro.observe(alvo);
  const vis = () => { parado = document.hidden; };
  document.addEventListener('visibilitychange', vis);

  return {
    girar: (l) => { ctl.autoRotate = l; },
    destruir: () => {
      cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis); window.clearTimeout(volta);
      ctl.dispose(); pm.dispose();
      cena.traverse((o) => {
        const m = o as T.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose());
      });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
