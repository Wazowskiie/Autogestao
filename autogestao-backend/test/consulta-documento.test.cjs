// Preenchimento automático do cadastro: CPF (Hub do Desenvolvedor), CNPJ (BrasilAPI) e CEP (ViaCEP)
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
require('reflect-metadata');
const { PrismaClient } = require('../dist/src/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const {
  DocumentLookupService, isValidCpf, isValidCnpj, brDateToIso, titleCaseName,
} = require('../dist/src/customers/document-lookup.service');

let db, server, prisma, lookup, shop;
const realFetch = global.fetch;
const calls = [];
function mockFetch(handler) {
  global.fetch = async (url) => {
    calls.push(String(url));
    const { status = 200, body } = handler(String(url));
    return { status, text: async () => JSON.stringify(body) };
  };
}

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  db = await PGlite.create();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const name of fs.readdirSync(dir).sort()) { const f = path.join(dir, name, 'migration.sql'); if (fs.existsSync(f)) await db.exec(fs.readFileSync(f, 'utf8')); }
  server = new PGLiteSocketServer({ db, port: 55481, host: '127.0.0.1', maxConnections: 10 }); await server.start();
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55481/postgres', max: 1 }) }); await prisma.$connect();
  lookup = new DocumentLookupService(prisma);
  shop = await prisma.dealership.create({ data: { name: 'Loja', slug: 'loja-doc' } });
});
afterEach(() => { global.fetch = realFetch; calls.length = 0; delete process.env.HUBDEV_TOKEN; });
after(async () => { if (prisma) await prisma.$disconnect(); if (server) await server.stop(); if (db) await db.close(); });

test('Validação e formatos', () => {
  assert.equal(isValidCpf('529.982.247-25'), true);
  assert.equal(isValidCpf('529.982.247-24'), false);
  assert.equal(isValidCpf('111.111.111-11'), false);
  assert.equal(isValidCnpj('11.222.333/0001-81'), true);
  assert.equal(isValidCnpj('11.222.333/0001-80'), false);
  assert.equal(brDateToIso('26/08/1939'), '1939-08-26');
  assert.equal(titleCaseName('JOSE DA SILVA DOS SANTOS'), 'Jose da Silva dos Santos');
});

test('CPF preenche nome e nascimento pelo Hub', async () => {
  process.env.HUBDEV_TOKEN = 'tk';
  mockFetch(() => ({ body: { status: true, return: 'OK', result: { nome_da_pf: 'MARIA DE SOUZA', data_nascimento: '02/03/1990', situacao_cadastral: 'REGULAR' } } }));
  const r = await lookup.lookupDocument(shop.id, '529.982.247-25');
  assert.equal(r.name, 'Maria de Souza');
  assert.equal(r.birthDate, '1990-03-02');
  assert.equal(r.situation, 'REGULAR');
  assert.match(calls[0], /ws\.hubdodesenvolvedor\.com\.br\/v2\/cpf\/\?cpf=52998224725&token=tk/);
});

test('CPF inválido não gasta consulta; sem token avisa', async () => {
  mockFetch(() => ({ body: {} }));
  await assert.rejects(lookup.lookupDocument(shop.id, '52998224724'), /CPF inválido/);
  await assert.rejects(lookup.lookupDocument(shop.id, '52998224725'), /HUBDEV_TOKEN/);
  assert.equal(calls.length, 0);
});

test('Hub sem saldo vira mensagem clara', async () => {
  process.env.HUBDEV_TOKEN = 'tk';
  mockFetch(() => ({ body: { return: 'NOK', message: 'Token Inválido ou sem saldo para a consulta.' } }));
  await assert.rejects(lookup.lookupDocument(shop.id, '52998224725'), /sem créditos/);
});

test('Cliente já cadastrado: avisa e não consulta', async () => {
  process.env.HUBDEV_TOKEN = 'tk';
  await prisma.customer.create({ data: { dealershipId: shop.id, name: 'Já Existe', document: '390.533.447-05' } });
  mockFetch(() => ({ body: {} }));
  const r = await lookup.lookupDocument(shop.id, '39053344705');
  assert.deepEqual(r.existingCustomer?.name, 'Já Existe');
  assert.equal(calls.length, 0);
});

test('CNPJ preenche razão social, contato e endereço', async () => {
  mockFetch(() => ({ body: {
    cnpj: '11222333000181', razao_social: 'MOTOS LTDA', descricao_situacao_cadastral: 'ATIVA',
    ddd_telefone_1: '8532221111', email: 'CONTATO@MOTOS.COM', cep: '60110535',
    descricao_tipo_de_logradouro: 'RUA', logradouro: 'JOAO CORDEIRO', numero: '3069', complemento: '',
    bairro: 'JOAQUIM TAVORA', municipio: 'FORTALEZA', uf: 'CE',
  } }));
  const r = await lookup.lookupDocument(shop.id, '11.222.333/0001-81');
  assert.equal(r.name, 'MOTOS LTDA');
  assert.equal(r.phone, '8532221111');
  assert.equal(r.email, 'contato@motos.com');
  assert.equal(r.address.street, 'RUA JOAO CORDEIRO');
  assert.equal(r.address.city, 'FORTALEZA');
});

test('CEP pelo ViaCEP, com BrasilAPI de reserva', async () => {
  mockFetch(() => ({ body: { cep: '60110-535', logradouro: 'Rua João Cordeiro', bairro: 'Joaquim Távora', localidade: 'Fortaleza', uf: 'CE' } }));
  assert.deepEqual(await lookup.lookupCep('60110-535'), { cep: '60110535', street: 'Rua João Cordeiro', district: 'Joaquim Távora', city: 'Fortaleza', state: 'CE' });

  calls.length = 0;
  mockFetch((url) => {
    if (url.includes('viacep')) throw new Error('fora do ar');
    return { body: { cep: '60110535', street: 'Rua X', neighborhood: 'Centro', city: 'Fortaleza', state: 'CE' } };
  });
  assert.equal((await lookup.lookupCep('60110535')).street, 'Rua X');

  mockFetch(() => ({ body: { erro: true } }));
  await assert.rejects(lookup.lookupCep('00000000'), /não encontrado/);
  await assert.rejects(lookup.lookupCep('123'), /8 números/);
});
