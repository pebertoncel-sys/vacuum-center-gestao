// Chaves do banco só deste computador. Usado pelo servidor (offline.mjs) e pelo instalador,
// que cria tudo ANTES de ligar o banco pela primeira vez: assim ele não precisa reiniciar logo depois.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { linhasDeChave, novaAssinatura } from './porteiro.mjs';

const ENV_BANCO = 'supabase/.env';
const ARQ_ASSINATURA = '.vc/chave-login.json';   // assina os logins; fora do GitHub e mantida nas atualizações
/** Devolve true quando criou alguma chave que faltava. */
export async function criarChaves() {
  const semAssinatura = !existsSync(ARQ_ASSINATURA);
  if (!existsSync(ARQ_ASSINATURA)) {
    await mkdir('.vc', { recursive: true });
    await writeFile(ARQ_ASSINATURA, novaAssinatura());
    spawnSync('icacls', [resolve(ARQ_ASSINATURA), '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], { stdio: 'ignore', windowsHide: true });
  }
  const atual = await readFile(ENV_BANCO, 'utf8').catch(() => '');
  const novas = linhasDeChave(atual);
  if (novas) await writeFile(ENV_BANCO, `${atual}${atual && !atual.endsWith('\n') ? '\r\n' : ''}${novas}\r\n`);
  return semAssinatura || !!novas;
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.chdir(dirname(fileURLToPath(import.meta.url)));
  if (await criarChaves()) console.log('NOVAS');
}
