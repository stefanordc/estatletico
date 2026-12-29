'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

const sliceBetween = (startMarker, endMarker) => {
    const start = appSource.indexOf(startMarker);
    assert.notEqual(start, -1, `Marcador inicial não encontrado: ${startMarker}`);
    const end = appSource.indexOf(endMarker, start);
    assert.notEqual(end, -1, `Marcador final não encontrado: ${endMarker}`);
    return appSource.slice(start, end);
};

test('isCadastroFormOpen retorna false quando #cadastros-section está oculto (ex.: usuário na página Elenco)', () => {
    const block = sliceBetween('const isCadastroFormOpen = ', 'const renderChangedCadastroIfVisible = ');
    let isHidden = true;
    const context = {
        document: {
            getElementById: (id) => id === 'cadastros-section'
                ? {
                    classList: { contains: (cls) => cls === 'hidden' && isHidden },
                    querySelector: () => ({ id: 'form-jogadores' })
                }
                : null
        }
    };
    vm.runInNewContext(`${block}\nglobalThis.isCadastroFormOpen = isCadastroFormOpen;`, context);

    assert.equal(context.isCadastroFormOpen(), false);
    isHidden = false;
    assert.equal(context.isCadastroFormOpen(), true);
});

test('attachMediaAccessors atualiza cache de mídia quando um registro recebe nova foto explícita', () => {
    const block = sliceBetween('const mediaValues = new Map();', 'const saveTableSnapshotToCache = ');
    const idbWrites = [];
    const context = {
        DEFAULT_CLUB_PHOTO: 'https://via.placeholder.com/100',
        DEFAULT_PLAYER_PHOTO: 'https://via.placeholder.com/150',
        DEFAULT_REF_PHOTO: 'https://via.placeholder.com/150',
        state: { isFormActive: false },
        isCadastroFormOpen: () => false,
        window: {
            EstatleticoSync: {
                MEDIA_COLUMN: { jogadores: 'foto' },
                mediaKey: (t, id) => `${t}:${id}`
            },
            dispatchEvent: () => {}
        },
        idbCache: {
            get: async () => null,
            set: async (key, val) => { idbWrites.push({ key, val }); return true; },
            delete: async () => true
        },
        supabaseClient: null
    };

    vm.runInNewContext(`${block}\nglobalThis.exports = { attachMediaAccessors, mediaValues };`, context);

    // Simula jogador previamente carregado sem foto no cache
    context.exports.mediaValues.set('jogadores:10', '');
    const updatedRow = { id: 10, nome_guerra: 'Igor Toledo', foto: 'data:image/jpeg;base64,REALPHOTO' };
    context.exports.attachMediaAccessors('jogadores', [updatedRow]);

    assert.equal(updatedRow.foto, 'data:image/jpeg;base64,REALPHOTO');
    assert.equal(context.exports.mediaValues.get('jogadores:10'), 'data:image/jpeg;base64,REALPHOTO');
    assert.equal(idbWrites.length, 1);
    assert.equal(idbWrites[0].val.value, 'data:image/jpeg;base64,REALPHOTO');
});

test('renderElenco atualiza o src da foto do jogador assim que requestMedia resolve', async () => {
    const usableBlock = sliceBetween('const isUsableMediaSrc = ', 'const getClubCrest = ');
    const elencoBlock = sliceBetween('const renderElenco = ', 'const showPlayerDetail = ');

    const imgEl = { src: '', isConnected: true };
    let resolvePhoto;
    const photoPromise = new Promise(r => { resolvePhoto = r; });

    const grid = {
        innerHTML: '',
        classList: { remove() {}, add() {} },
        querySelector: (sel) => (sel === 'img[data-elenco-player-id="77"]' ? imgEl : null)
    };
    const elements = {
        'elenco-grid-container': grid,
        'player-detail-container': { classList: { add() {}, remove() {} } },
        'elenco-filter-temporada': { value: '2026' },
        'elenco-filter-nome': { value: '' },
        'elenco-filter-posicao': { value: '' },
        'elenco-filter-nacionalidade': { value: '' },
        'elenco-filter-status': { value: '' },
        'elenco-filter-idade-min': { value: '' },
        'elenco-filter-idade-max': { value: '' }
    };

    const context = {
        DEFAULT_PLAYER_PHOTO: 'https://via.placeholder.com/150',
        DEFAULT_REF_PHOTO: 'https://via.placeholder.com/150',
        DEFAULT_CLUB_PHOTO: 'https://via.placeholder.com/100',
        document: { getElementById: (id) => elements[id] || null },
        window: { EstatleticoSync: { MEDIA_COLUMN: { jogadores: 'foto' } } },
        state: {
            jogadores: [
                { id: 77, nome_guerra: 'Patrick', posicao: 'Volante', temporada: '2026', nascimento: '2004-01-01', nacionalidade: 'Brasil', numero: '20', foto: 'https://via.placeholder.com/150' }
            ]
        },
        calculateAgeAtEndOfYear: () => 22,
        populateFilter: () => {},
        requestMedia: () => photoPromise
    };

    vm.runInNewContext(`${usableBlock}\n${elencoBlock}\nglobalThis.renderElenco = renderElenco;`, context);
    context.renderElenco();

    // Não mostra o placeholder feio "via.placeholder.com/150"
    assert.doesNotMatch(grid.innerHTML, /via\.placeholder\.com\/150/);
    assert.match(grid.innerHTML, /data-elenco-player-id="77"/);

    // Quando a foto real chega do Supabase, atualiza o <img> diretamente
    resolvePhoto('data:image/png;base64,PATRICKPHOTO');
    await photoPromise;
    await new Promise(r => setTimeout(r, 0));

    assert.equal(imgEl.src, 'data:image/png;base64,PATRICKPHOTO');
});
