-- =============================================================================
-- Dados FICTÍCIOS para desenvolvimento local (supabase db reset).
-- Não representam clientes, modelos ou leituras reais da Vacuum Center.
-- Usuários não são criados aqui: veja scripts/bootstrap-admin.sql.
-- =============================================================================

insert into public.customers (id, name, trade_name, cnpj, email, city, state) values
  ('11111111-1111-4111-8111-111111111111', 'Embalagens Exemplo Ltda', 'Exemplo Pack', '11222333000181', 'compras@exemplo.com', 'Campinas', 'SP'),
  ('22222222-2222-4222-8222-222222222222', 'Farmacêutica Fictícia S.A.', 'FarmaFic', '44555666000172', 'engenharia@farmafic.com', 'Guarulhos', 'SP'),
  ('33333333-3333-4333-8333-333333333333', 'Descartáveis Modelo Ind.', 'Modelo Desc', '77888999000163', 'pcp@modelo.com', 'Joinville', 'SC');

insert into public.machine_models (id, code, name, category, forming_area_mm, max_sheet_thickness_mm, nominal_cycles_per_min, power_kw, voltage, description) values
  ('a0000000-0000-4000-8000-000000000001', 'VC-AUT-650',  'Termoformadora Automática 650',     'AUTOMATICA',     '650 x 450', 1.50, 18, 42, '380 V trifásico', 'Alimentação por bobina, corte em linha (exemplo)'),
  ('a0000000-0000-4000-8000-000000000002', 'VC-AUT-1000', 'Termoformadora Automática 1000',    'AUTOMATICA',     '1000 x 700', 2.00, 14, 68, '380 V trifásico', 'Alta produtividade para bandejas (exemplo)'),
  ('a0000000-0000-4000-8000-000000000003', 'VC-SEMI-800', 'Termoformadora Semiautomática 800', 'SEMIAUTOMATICA', '800 x 600', 6.00, 3,  24, '220 V trifásico', 'Alimentação manual por chapa (exemplo)'),
  ('a0000000-0000-4000-8000-000000000004', 'VC-SEL-400',  'Seladora de Blister 400',           'SELADORA',       '400 x 300', null, 12, 8,  '220 V',           'Selagem por placa aquecida (exemplo)');

insert into public.equipment (id, tag, name, kind, machine_model_id, location) values
  ('e0000000-0000-4000-8000-000000000001', 'TF-01', 'Termoformadora linha 1', 'TERMOFORMADORA',  'a0000000-0000-4000-8000-000000000001', 'Galpão A — Try-out'),
  ('e0000000-0000-4000-8000-000000000002', 'TF-02', 'Termoformadora linha 2', 'TERMOFORMADORA',  'a0000000-0000-4000-8000-000000000003', 'Galpão A — Try-out'),
  ('e0000000-0000-4000-8000-000000000003', 'SB-01', 'Seladora bancada 1',     'SELADORA_BLISTER','a0000000-0000-4000-8000-000000000004', 'Galpão B — Testes');

-- Leituras fictícias das últimas 24 h (a cada 30 min)
insert into public.equipment_readings (equipment_id, recorded_at, status, cycles_per_min, heater_temp_c, vacuum_kpa, units_produced, units_rejected, source)
select e.id,
       now() - (g * interval '30 minutes'),
       (case when e.tag = 'TF-02' and g between 4 and 7 then 'PARADA'
             when e.tag = 'SB-01' and g < 2 then 'SETUP' else 'OPERANDO' end)::public.equipment_status,
       case when e.tag = 'SB-01' then 10 + (g % 3) else 14 + (g % 5) end,
       case when e.tag = 'SB-01' then 165 + (g % 7) else 380 + (g % 11) end,
       case when e.tag = 'SB-01' then null else -82 - (g % 6) end,
       case when e.tag = 'TF-02' and g between 4 and 7 then 0 else 400 + (g * 7) % 90 end,
       case when e.tag = 'TF-02' and g between 4 and 7 then 0 else (g * 3) % 9 end,
       'manual'
  from public.equipment e, generate_series(0, 47) g;

insert into public.materials (sku, name, category, unit, min_stock, location, supplier) values
  ('MP-PET-050',  'Bobina PET 0,50 mm',              'MATERIA_PRIMA',  'kg', 800, 'Almox. 1 / R01', 'Fornecedor A'),
  ('MP-PVC-030',  'Bobina PVC 0,30 mm',              'MATERIA_PRIMA',  'kg', 500, 'Almox. 1 / R02', 'Fornecedor A'),
  ('MP-AL-6061',  'Chapa alumínio 6061 (molde)',     'MATERIA_PRIMA',  'kg', 200, 'Ferramentaria',  'Fornecedor B'),
  ('CP-CLP-01',   'CLP compacto 24 E/S',             'COMPONENTE',     'un', 4,   'Almox. 2 / E05', 'Fornecedor C'),
  ('CP-RES-IR',   'Resistência infravermelha 650 W', 'COMPONENTE',     'un', 60,  'Almox. 2 / E02', 'Fornecedor D'),
  ('CP-BV-40',    'Bomba de vácuo 40 m³/h',          'COMPONENTE',     'un', 2,   'Almox. 2 / P01', 'Fornecedor E'),
  ('PR-VED-SIL',  'Vedação de silicone (kit)',       'PECA_REPOSICAO', 'cj', 10,  'Almox. 3 / G01', 'Fornecedor F'),
  ('PR-TERM-K',   'Termopar tipo K',                 'PECA_REPOSICAO', 'un', 15,  'Almox. 3 / G03', 'Fornecedor D');

insert into public.stock_movements (material_id, kind, quantity, reason, reference)
select id, 'ENTRADA', q, 'Saldo inicial (seed)', 'SEED'
  from (values ('MP-PET-050', 1250), ('MP-PVC-030', 320), ('MP-AL-6061', 410), ('CP-CLP-01', 6),
               ('CP-RES-IR', 24), ('CP-BV-40', 1), ('PR-VED-SIL', 0.0), ('PR-TERM-K', 18)) v(sku, q)
  join public.materials m using (sku)
 where q > 0;

insert into public.tooling (code, description, kind, customer_id, machine_model_id, status, location, material, cavities) values
  ('MD-0101', 'Molde bandeja 4 cavidades',     'MOLDE',      '11111111-1111-4111-8111-111111111111', 'a0000000-0000-4000-8000-000000000001', 'COM_CLIENTE',   'Cliente — Campinas', 'Alumínio', 4),
  ('MD-0102', 'Molde blister comprimidos 10x', 'MOLDE',      '22222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000004', 'EM_MANUTENCAO', 'Ferramentaria — bancada 2', 'Alumínio', 10),
  ('FR-0201', 'Faca de corte 650',             'FERRAMENTA', null,                                    'a0000000-0000-4000-8000-000000000001', 'DISPONIVEL',    'Ferramentaria — armário F1', 'Aço', null),
  ('MD-0103', 'Molde copo 200 ml',             'MOLDE',      '33333333-3333-4333-8333-333333333333', 'a0000000-0000-4000-8000-000000000002', 'EM_FABRICACAO', 'Usinagem CNC', 'Alumínio', 12);

insert into public.sales_orders (id, customer_id, status, order_date, expected_delivery, notes) values
  ('b0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'CONFIRMADO', current_date - 40, current_date + 20, 'Cliente pediu try-out com material próprio'),
  ('b0000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'CONFIRMADO', current_date - 10, current_date + 45, null),
  ('b0000000-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', 'RASCUNHO',   current_date,      null,              'Aguardando aprovação técnica');

insert into public.sales_order_items (id, sales_order_id, machine_model_id, description, quantity, unit_price) values
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Termoformadora Automática 650', 1, 890000),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'Seladora de Blister 400',      2, 185000),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Termoformadora Automática 1000',1, 1350000);

-- OP vinculada ao primeiro pedido, com etapas já avançadas
insert into public.production_orders (id, title, sales_order_id, sales_order_item_id, machine_model_id, status, priority, planned_start, due_date, started_at)
values ('d0000000-0000-4000-8000-000000000001', 'Termoformadora Automática 650',
        'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-000000000001', 'EM_ANDAMENTO', 1, current_date - 30, current_date + 15, now() - interval '30 days');

update public.production_stages
   set status = 'CONCLUIDA', started_at = now() - interval '30 days', completed_at = now() - (interval '1 day' * (30 - sequence * 6))
 where production_order_id = 'd0000000-0000-4000-8000-000000000001' and sequence <= 4;
update public.production_stages
   set status = 'EM_ANDAMENTO', started_at = now() - interval '5 days'
 where production_order_id = 'd0000000-0000-4000-8000-000000000001' and sequence = 5;
update public.sales_orders set status = 'EM_PRODUCAO' where id = 'b0000000-0000-4000-8000-000000000001';

insert into public.production_orders (title, machine_model_id, priority, planned_start, due_date)
values ('Seladora de Blister 400 — estoque', 'a0000000-0000-4000-8000-000000000004', 3, current_date + 5, current_date + 60);

insert into public.customer_machines (serial_number, machine_model_id, customer_id, installed_at, warranty_until, preventive_interval_days, site_location) values
  ('VC650-2023-0007', 'a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', current_date - 400, current_date - 35, 180, 'Linha de bandejas'),
  ('VC400-2024-0012', 'a0000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', current_date - 170, current_date + 195, 120, 'Sala limpa 2'),
  ('VC800-2022-0003', 'a0000000-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', current_date - 900, current_date - 535, 180, 'Setor de copos');

insert into public.maintenance_orders (customer_machine_id, kind, status, scheduled_for, description)
select id, 'PREVENTIVA', 'AGENDADA', now() + interval '3 days', 'Preventiva semestral: resistências, vedação e calibração de termopares'
  from public.customer_machines where serial_number = 'VC650-2023-0007';
insert into public.maintenance_orders (customer_machine_id, kind, status, scheduled_for, description)
select id, 'CORRETIVA', 'AGENDADA', now() - interval '1 day', 'Falha intermitente no vácuo — verificar bomba e mangueiras'
  from public.customer_machines where serial_number = 'VC800-2022-0003';

-- -----------------------------------------------------------------------------
-- Módulos da migration 0011 (dados FICTÍCIOS)
-- -----------------------------------------------------------------------------
update public.materials set unit_cost = v.cost
  from (values ('MP-PET-050', 18.90), ('MP-PVC-030', 14.50), ('MP-AL-6061', 42.00)) as v(sku, cost)
 where materials.sku = v.sku;

insert into public.departments (code, name, kind, description) values
  ('ADM',   'Administração',            'SETOR', 'Diretoria, financeiro e RH'),
  ('PROD',  'Produção',                 'SETOR', 'Montagem e testes de termoformadoras e seladoras'),
  ('FERR',  'Ferramentaria',            'AREA',  'Fabricação e manutenção de moldes'),
  ('ALMOX', 'Almoxarifado',             'SETOR', 'Estoque de matérias-primas e componentes'),
  ('COM',   'Comercial',                'SETOR', 'Vendas e pós-venda'),
  ('ASSIST','Assistência técnica',      'SETOR', 'Manutenção em campo e suporte');
update public.departments set parent_id = (select id from public.departments where code = 'PROD') where code = 'FERR';

insert into public.job_functions (code, name, description) values
  ('MONT-MEC', 'Montador mecânico',    'Montagem de estruturas e conjuntos'),
  ('ELETR',    'Eletricista de painel','Montagem e testes de painéis elétricos e CLP'),
  ('FERRAM',   'Ferramenteiro',        'Usinagem e ajuste de moldes'),
  ('ALMOX',    'Almoxarife',           'Recebimento, separação e inventário'),
  ('TEC-CAMPO','Técnico de campo',     'Instalação e manutenção em clientes');

insert into public.expenses (category, description, amount, expense_date, department_id)
select v.cat, v.descr, v.amount, current_date - v.days, d.id
  from (values ('ENERGIA',    'Conta de energia — galpões A/B', 18450.00, 5,  'PROD'),
               ('LOGISTICA',  'Frete de máquina para cliente',   3200.00,  12, 'COM'),
               ('MANUTENCAO', 'Reparo de compressor',            1890.00,  20, 'PROD'),
               ('SERVICOS',   'Calibração de instrumentos',      950.00,   34, 'ASSIST'),
               ('MATERIAL',   'Consumíveis de ferramentaria',    1275.40,  40, 'FERR')) as v(cat, descr, amount, days, dep)
  join public.departments d on d.code = v.dep;
