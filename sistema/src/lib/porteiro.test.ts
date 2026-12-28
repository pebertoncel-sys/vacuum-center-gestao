import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo do servidor, sem tipos
import { cabecalhosDaResposta, credenciais, criarLimite, limitesDoLogin, limparEndereco, linhasDeChave, politica } from '../../porteiro.mjs';

const jwt = (role: string) => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.y`;

describe('porteiro do sistema', () => {
  it('recusa a chave mestra em qualquer lugar', () => {
    const m = jwt('service_role');
    expect(credenciais({ apikey: m }, 'C')).toBeNull();
    expect(credenciais({ authorization: `Bearer ${m}`, apikey: jwt('anon') }, 'C')).toBeNull();
    expect(credenciais({ apikey: 'sb_secret_abc' }, 'C')).toBeNull();
    expect(credenciais({ authorization: 'Bearer sb_secret_abc' }, 'C')).toBeNull();
    expect(credenciais({ authorization: 'Basic abc' }, 'C')).toBeNull();
    expect(limparEndereco('/rest/v1/profiles?select=id&apikey=abc&APIKEY=d')).toBe('/rest/v1/profiles?select=id');
  });
  it('usa a chave deste computador e mantém o login da pessoa', () => {
    const p = jwt('authenticated');
    expect(credenciais({ authorization: `Bearer ${p}`, apikey: jwt('anon') }, 'C')).toEqual({ authorization: `Bearer ${p}`, apikey: 'C' });
    expect(credenciais({ authorization: `Bearer ${jwt('anon')}`, apikey: jwt('anon') }, 'C')).toEqual({ authorization: 'Bearer C', apikey: 'C' });
    expect(credenciais({}, 'C')).toEqual({});
  });
  it('cria só as chaves que faltam', () => {
    expect(linhasDeChave('SMTP_USER=a').split('\r\n')).toHaveLength(4);
    expect(linhasDeChave(linhasDeChave(''))).toBe('');
  });
  it('limita senhas erradas por pessoa e libera depois de 15 minutos', () => {
    const l = criarLimite(), k = limitesDoLogin('1.1.1.1', 'a@b.c'), chaves = k.map(([c]: [string]) => c);
    for (let i = 0; i < 7; i++) l.anotar(chaves, 1000);
    expect(l.estourou(k, 1000)).toBe(false);
    l.anotar(chaves, 1000);
    expect(l.estourou(k, 1000)).toBe(true);
    expect(l.estourou(limitesDoLogin('1.1.1.1', 'outra@b.c'), 1000)).toBe(false);
    expect(l.estourou(k, 1000 + 16 * 60_000)).toBe(false);
  });
  it('anexo nunca roda como página do sistema; foto, PDF e planilha seguem normais', () => {
    const h = (t: string) => cabecalhosDaResposta('/storage/v1/object/sign/x', { 'content-type': t, 'access-control-allow-origin': '*' });
    expect(h('text/html; charset=utf-8')).toMatchObject({ 'content-type': 'application/octet-stream', 'content-disposition': 'attachment' });
    expect(h('image/svg+xml')['content-security-policy']).toContain('sandbox');
    expect(h('application/pdf')['content-security-policy']).toBeUndefined();
    expect(h('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')['content-type']).toContain('openxml');
    expect(h('image/png')['access-control-allow-origin']).toBeUndefined();
  });
  it('a política libera só o trecho da própria página', () => {
    expect(politica('<script>a()</script><script type="module" src="/x.js"></script>')).toMatch(/script-src 'self' 'sha256-[\w+/=]+';/);
  });
});
