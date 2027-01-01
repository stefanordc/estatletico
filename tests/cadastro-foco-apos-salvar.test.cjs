'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// Executa o app.js completo sobre o index.html real, sem rede.
const abrirCadastro = () => {
    const dom = new JSDOM(read('index.html'), {
        url: 'http://localhost/#cadastros/jogadores', runScripts: 'outside-only', pretendToBeVisual: true,
        virtualConsole: new VirtualConsole()
    });
    const w = dom.window;
    w.scrollTo = () => {};
    w.Chart = class { static defaults = { font: {} }; destroy() {} update() {} };
    w.salvos = [];
    w.EstatleticoData = { cacheKey: 'teste' };
    // Não inicia login nem carga de dados: o teste monta o estado necessário.
    [w, w.document].forEach(alvo => {
        const ouvir = alvo.addEventListener.bind(alvo);
        alvo.addEventListener = (tipo, ...args) => { if (tipo !== 'DOMContentLoaded') ouvir(tipo, ...args); };
    });
    w.eval(`${read('player-autofill-utils.js')}\n${read('app.js')}
        supabaseClient = { from: () => ({ upsert: async rows => { window.salvos.push(...rows); return { error: null }; } }) };
        state.auth.user = { email: ADMIN_EMAIL };
        state.isSeasonFixed = true; state.fixedSeason = '1994'; state.jogadores = [];
        document.getElementById('cadastros-section').classList.remove('hidden');
        renderTab('jogadores');`);
    const el = id => w.document.getElementById(id);
    const salvar = nome => {
        el('input-nome-completo').value = nome;
        el('input-nome-guerra').value = nome;
        el('input-posicao').value = 'Volante';
        const botao = w.document.querySelector('#form-jogadores button[type="submit"]');
        botao.focus();
        botao.click();
    };
    return { dom, w, el, salvar };
};

test('após salvar um jogador, o foco volta ao nome completo com o formulário limpo', async () => {
    const { dom, w, el, salvar } = abrirCadastro();
    try {
        for (const nome of ['Valdir Benedito', 'Outro Jogador']) {
            salvar(nome);
            await new Promise(resolve => setTimeout(resolve, 20));
            assert.equal(w.salvos.at(-1).nome_completo, nome);
            assert.equal(w.document.activeElement.id, 'input-nome-completo');
            assert.equal(el('input-nome-completo').value, '');
            assert.equal(el('input-temporada').value, '1994');
        }
    } finally { dom.window.close(); }
});

test('cadastro duplicado não salva nem limpa o formulário', async () => {
    const { dom, w, el, salvar } = abrirCadastro();
    try {
        salvar('Valdir Benedito');
        salvar('Valdir Benedito');
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(w.salvos.length, 1);
        assert.equal(el('input-nome-completo').value, 'Valdir Benedito');
    } finally { dom.window.close(); }
});
