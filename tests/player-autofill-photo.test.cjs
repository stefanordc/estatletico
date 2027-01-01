'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const handler = app.slice(app.indexOf('const focusSaveButtonFrom = '), app.indexOf('// INITIAL LISTENERS'));
const PLACEHOLDER = 'https://via.placeholder.com/150';
const FOTO = 'data:image/jpeg;base64,QUJD';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const row = (id, temporada, extra = {}) => ({
    id, temporada, id_jogador: 1, nome_completo: 'Valdir Benedito', nome_guerra: 'Valdir Benedito',
    posicao: 'Volante', nacionalidade: 'Brasil', nascimento: '1965-10-25',
    // Mesmo comportamento do app: o acesso devolve o placeholder até a mídia carregar.
    get foto() { return PLACEHOLDER; }, ...extra
});

const setup = (players, photos, delay = 0) => {
    const dom = new JSDOM(`<form><input id="input-nome-completo"><input id="input-nome-guerra"><input id="input-posicao">
        <input id="input-nacionalidade" value="Brasil"><input id="input-nascimento">
        <div id="paste-area-jogador">Ctrl+V</div><input type="hidden" id="foto-input-jogador"><button type="submit" id="salvar">Cadastrar</button></form>`, { runScripts: 'outside-only' });
    const w = dom.window;
    w.state = { jogadores: players };
    w.requested = [];
    w.requestMedia = async (table, id) => { w.requested.push(id); await wait(delay); return photos[id] || PLACEHOLDER; };
    w.supabaseClient = { from: () => ({ select: () => ({ eq: (_c, id) => ({ limit: async () => ({ data: [{ foto: photos[id] }] }) }) }) }) };
    w.showToast = () => {};
    w.eval(`${read('player-autofill-utils.js')}\n${handler}\nsetupAutofillHandler();`);
    const el = id => w.document.getElementById(id);
    const type = name => { el('input-nome-completo').value = name; el('input-nome-completo').dispatchEvent(new w.Event('input')); };
    return { w, el, type, next: () => el('input-nome-guerra').focus() };
};

test('autopreenchimento busca a foto real em vez de usar o placeholder', async () => {
    const f = setup([row(1, '1994')], { 1: FOTO });
    f.type('Valdir Benedito'); f.next(); await wait(30);
    assert.equal(f.el('input-posicao').value, 'Volante');
    assert.equal(f.el('foto-input-jogador').value, FOTO);
    assert.equal(f.el('paste-area-jogador').querySelector('img').getAttribute('src'), FOTO);
});

test('usa a foto de outra temporada quando a mais recente não tem', async () => {
    const f = setup([row(1, '1993'), row(2, '1995')], { 1: FOTO, 2: 'https://via.placeholder.com/40' });
    f.type('Valdir Benedito'); f.next(); await wait(30);
    assert.deepEqual([...f.w.requested], [2, 1]);
    assert.equal(f.el('foto-input-jogador').value, FOTO);
});

test('sem foto cadastrada, mantém a área de colagem e não preenche placeholder', async () => {
    const f = setup([row(1, '1994')], {});
    f.type('Valdir Benedito'); f.next(); await wait(30);
    assert.equal(f.el('foto-input-jogador').value, '');
    assert.equal(f.el('paste-area-jogador').textContent, 'Ctrl+V');
});

test('não usa foto de homônimo com outra data de nascimento', async () => {
    const f = setup([row(1, '1993', { id_jogador: 9, nascimento: '1980-01-01' }), row(2, '1995')], { 1: FOTO });
    f.type('Valdir Benedito'); f.next(); await wait(30);
    assert.equal(f.el('foto-input-jogador').value, '');
});

test('trocar o nome remove a foto automática do jogador anterior', async () => {
    const f = setup([row(1, '1994')], { 1: FOTO });
    f.type('Valdir Benedito'); f.next(); await wait(30);
    f.type('Outro Jogador');
    assert.equal(f.el('foto-input-jogador').value, '');
    assert.equal(f.el('paste-area-jogador').querySelector('img'), null);
});

test('foto colada durante a busca não é substituída', async () => {
    const f = setup([row(1, '1994')], { 1: FOTO }, 30);
    f.type('Valdir Benedito'); f.next(); await wait(5);
    f.el('paste-area-jogador').dispatchEvent(new f.w.Event('paste'));
    f.el('foto-input-jogador').value = 'colada';
    await wait(60);
    assert.equal(f.el('foto-input-jogador').value, 'colada');
});

test('jogador já cadastrado: foco vai ao botão de salvar somente depois de a foto carregar', async () => {
    const f = setup([row(1, '1994')], { 1: FOTO }, 40);
    f.type('Valdir Benedito'); f.next(); await wait(10);
    assert.equal(f.w.document.activeElement.id, 'input-nome-guerra');
    await wait(70);
    assert.equal(f.el('foto-input-jogador').value, FOTO);
    assert.equal(f.w.document.activeElement.id, 'salvar');
});

test('jogador cadastrado sem foto também leva o foco ao botão de salvar', async () => {
    const f = setup([row(1, '1994')], {});
    f.type('Valdir Benedito'); f.next(); await wait(30);
    assert.equal(f.w.document.activeElement.id, 'salvar');
});

test('permite voltar ao nome de guerra sem o foco ser desviado de novo', async () => {
    const f = setup([row(1, '1994')], { 1: FOTO });
    f.type('Valdir Benedito'); f.next(); await wait(30);
    f.next(); await wait(30);
    assert.equal(f.w.document.activeElement.id, 'input-nome-guerra');
});

test('não desvia o foco na edição, nem para jogador novo, nem se o usuário mudou de campo', async () => {
    const edit = setup([row(1, '1994')], { 1: FOTO });
    edit.w.state.editingId = 1;
    edit.type('Valdir Benedito'); edit.next(); await wait(30);
    assert.equal(edit.w.document.activeElement.id, 'input-nome-guerra');

    const novo = setup([row(1, '1994')], { 1: FOTO });
    novo.w.supabaseClient = null;
    novo.type('Jogador Inédito'); novo.next(); await wait(30);
    assert.equal(novo.w.document.activeElement.id, 'input-nome-guerra');

    const moved = setup([row(1, '1994')], { 1: FOTO }, 30);
    moved.type('Valdir Benedito'); moved.next(); await wait(5);
    moved.el('input-posicao').focus(); await wait(60);
    assert.equal(moved.w.document.activeElement.id, 'input-posicao');
});
