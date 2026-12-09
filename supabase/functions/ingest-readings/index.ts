// POST /functions/v1/ingest-readings   (verify_jwt = false; autenticação por chave de dispositivo)
// Cabeçalho: x-device-key: <chave do gateway da máquina>
// Corpo: { readings: [{ recorded_at?, status, cycles_per_min?, heater_temp_c?, vacuum_kpa?,
//                       units_produced?, units_rejected? }] }   (máx. 100 por lote)
//
// PROPOSTA: a integração com as termoformadoras/seladoras ainda precisa ser
// validada com a Vacuum Center (quais variáveis, origem e frequência). Este
// endpoint define o contrato para que um gateway (CLP/IoT) envie dados.

import { HttpError, fromDbError, handler, json } from '../_shared/http.ts';
import { admin } from '../_shared/supabase.ts';
import { sha256Hex } from '../_shared/tokens.ts';

const STATUSES = ['OPERANDO', 'SETUP', 'PARADA', 'MANUTENCAO', 'OFFLINE'];

function num(v: unknown): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(400, 'Valor numérico inválido');
  return v;
}

Deno.serve(
  handler(async (req, body) => {
    const key = req.headers.get('x-device-key') ?? '';
    if (key.length < 32 || key.length > 128) throw new HttpError(401, 'Dispositivo não autorizado');
    const keyHash = await sha256Hex(key);

    const readings = body.readings;
    if (!Array.isArray(readings) || readings.length === 0 || readings.length > 100) {
      throw new HttpError(400, 'Envie de 1 a 100 leituras em "readings"');
    }

    let accepted = 0;
    for (const r of readings as Record<string, unknown>[]) {
      const status = String(r.status ?? '');
      if (!STATUSES.includes(status)) throw new HttpError(400, `Status inválido: ${status}`);
      const recordedAt = typeof r.recorded_at === 'string' ? new Date(r.recorded_at) : new Date();
      if (Number.isNaN(recordedAt.getTime())) throw new HttpError(400, 'recorded_at inválido');

      const { error } = await admin.rpc('ingest_equipment_reading', {
        p_key_hash: keyHash,
        p_recorded_at: recordedAt.toISOString(),
        p_status: status,
        p_cycles: num(r.cycles_per_min),
        p_temp: num(r.heater_temp_c),
        p_vacuum: num(r.vacuum_kpa),
        p_produced: num(r.units_produced),
        p_rejected: num(r.units_rejected),
      });
      if (error) {
        if (error.code === '42501') throw new HttpError(401, 'Dispositivo não autorizado');
        throw fromDbError(error);
      }
      accepted++;
    }
    return json(req, 202, { accepted });
  }),
);
