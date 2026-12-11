// Tipos do gerador de QR code (qr.mjs), usado pelo servidor e pelas telas.
export function qrMatriz(texto: string, mascaraFixa?: number | null): boolean[][];
export function qrSvg(texto: string, opcoes?: { margem?: number; cor?: string; fundo?: string }): string;
export function qrTerminal(texto: string): string;
