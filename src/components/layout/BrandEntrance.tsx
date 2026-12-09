import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronsRight, Clapperboard, Volume2, VolumeX } from 'lucide-react';
import logo from '../../../public/brand/vacuum-center.svg';
import rotary from '../../../portable/catalog/SBG-0.webp';
import forming from '../../../portable/catalog/VCG-2.webp';
import soundtrack from './opening-sound.mp3';
import './brand-entrance.css';

const motionPreference = '(prefers-reduced-motion: reduce)';
const seen = new Set<string>();
const filmDurationMs = 7300;

function firstVisit(key: string) {
  if (seen.has(key) || window.matchMedia(motionPreference).matches) return false;
  try { return !sessionStorage.getItem(key); }
  catch { return true; }
}

export function ReplayOpening({ onClick }: { onClick: () => void }) {
  return <button type="button" className="vc-replay" onClick={onClick}><Clapperboard aria-hidden="true" />Rever abertura</button>;
}

function OpeningFilm({ finish, prepare }: { finish: () => void; prepare: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [running, setRunning] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const [audible, setAudible] = useState(false);
  function toggleSound() {
    const player = audio.current;
    if (!player) return;
    if (!player.paused) { player.pause(); return; }
    const clock = ref.current?.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === 'vc-film-exit');
    player.currentTime = Math.max(0, Number(clock?.currentTime ?? 0) / 1000);
    player.play().catch(() => setAudible(false));
  }
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    let active = true;
    const start = () => { if (active) setRunning(true); };
    const fallback = window.setTimeout(start, 1200);
    Promise.allSettled(Array.from(dialog.querySelectorAll('img'), img => img.decode())).then(start);
    return () => { active = false; clearTimeout(fallback); dialog.close(); };
  }, []);
  useEffect(() => {
    if (!running) return;
    const motion = window.matchMedia(motionPreference);
    const timer = window.setTimeout(finish, motion.matches ? 1400 : filmDurationMs + 250);
    const warmup = window.setTimeout(prepare, filmDurationMs * .65);
    const changed = () => { if (motion.matches) finish(); };
    motion.addEventListener('change', changed);
    return () => { clearTimeout(timer); clearTimeout(warmup); motion.removeEventListener('change', changed); };
  }, [finish, prepare, running]);

  return <dialog ref={ref} className="vc-film" data-running={running} aria-label="Abertura Vacuum Center"
    style={{ '--film-duration': filmDurationMs + 'ms' } as CSSProperties}
    onAnimationEnd={event => { if (event.target === ref.current && event.animationName === 'vc-film-exit') finish(); }}
    onCancel={event => { event.preventDefault(); finish(); }}>
    <div className="vc-film-set" aria-hidden="true">
      <div className="vc-film-shot vc-film-rotary">
        <img className="vc-film-photo" src={rotary} alt="" />
        <div className="vc-film-caption"><span>Seladora de blister</span><b>SBG</b></div>
      </div>
      <div className="vc-film-shot vc-film-forming">
        <img className="vc-film-photo" src={forming} alt="" />
        <div className="vc-film-caption"><span>Termoformadora automática</span><b>VCG</b></div>
      </div>
      <div className="vc-film-signature">
        <div className="vc-film-rings" />
        <div className="vc-film-camera"><img src={logo} alt="" className="vc-film-imprint" /></div>
      </div>
    </div>
    <button autoFocus type="button" className="vc-film-skip" onClick={finish}>Pular abertura <ChevronsRight aria-hidden="true" /></button>
    <audio ref={audio} src={soundtrack} preload="auto" onPlay={() => setAudible(true)} onPause={() => setAudible(false)} />
    <button type="button" className="vc-film-skip vc-film-sound" aria-label={audible ? 'Silenciar abertura' : 'Ativar som da abertura'} onClick={toggleSound}>
      {audible ? <Volume2 aria-hidden="true"/> : <VolumeX aria-hidden="true"/>} Som
    </button>
  </dialog>;
}

export function BrandEntrance({ edition, children }: {
  edition: 'login' | 'portable';
  children: (replay: () => void) => ReactNode;
}) {
  const key = 'vc-opening-1:' + edition;
  const [playing, setPlaying] = useState(() => firstVisit(key));
  const [entered, setEntered] = useState(!playing);
  const prepare = useCallback(() => {
    // A deep-linked editor opens its own native dialog and must open after the film.
    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    if (!params.has('registro') && !params.has('janela')) setEntered(true);
  }, []);
  const finish = useCallback(() => { setEntered(true); setPlaying(false); }, []);
  useEffect(() => {
    seen.add(key);
    try { sessionStorage.setItem(key, '1'); } catch { /* Continue in memory. */ }
  }, [key]);
  return <>
    {entered && children(() => setPlaying(true))}
    {playing && <OpeningFilm finish={finish} prepare={prepare} />}
  </>;
}
