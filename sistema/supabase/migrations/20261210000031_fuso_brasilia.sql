-- Fuso horário de Brasília no banco.
-- Antes o banco usava UTC (Londres): depois das 21h, "hoje" já virava o dia seguinte
-- (ex.: pedido criado às 22h do dia 10 saía com data 11). Datas automáticas
-- (current_date) e conversões passam a seguir o horário de Brasília.
-- Horários gravados (timestamptz) não mudam: só a forma de ler "o dia de hoje".
do $$
begin
  execute format('alter database %I set timezone to %L', current_database(), 'America/Sao_Paulo');
end $$;
alter role authenticated set timezone to 'America/Sao_Paulo';
alter role anon set timezone to 'America/Sao_Paulo';
alter role service_role set timezone to 'America/Sao_Paulo';
alter role authenticator set timezone to 'America/Sao_Paulo';
