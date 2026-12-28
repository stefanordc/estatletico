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

const createFakeEl = (id = '') => {
    const listeners = new Map();
    const classes = new Set(['hidden']);
    return {
        id,
        innerHTML: '',
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)),
            remove: (...c) => c.forEach(x => classes.delete(x)),
            contains: (c) => classes.has(c)
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        querySelectorAll: () => [],
        querySelector: () => null,
        dispatch(type) {
            for (const fn of listeners.get(type) || []) fn({ target: this });
        }
    };
};

const createSlicerHarness = (batch, existingJogos = []) => {
    const escapeBlock = sliceBetween('const escapeCadastroOption = ', 'const getCadastroJogadoresPositions = ');
    const slicerBlock = sliceBetween('const buildGameCsvCatalogs = ', 'const loadBatchGameAtIndex = ');

    const slicerEl = createFakeEl('csv-batch-slicer');
    const bannerEl = createFakeEl('csv-missing-banner');
    const buttons = new Map([
        ['csv-batch-slicer', slicerEl],
        ['csv-missing-banner', bannerEl],
        ['btn-batch-prev', createFakeEl('btn-batch-prev')],
        ['btn-batch-next', createFakeEl('btn-batch-next')],
        ['btn-batch-skip', createFakeEl('btn-batch-skip')],
        ['btn-batch-close', createFakeEl('btn-batch-close')],
        ['btn-csv-missing-close', createFakeEl('btn-csv-missing-close')],
        ['btn-csv-revalidate', createFakeEl('btn-csv-revalidate')]
    ]);

    const loadedIndexes = [];
    const context = {
        state: {
            jogos: existingJogos,
            adversarios: [],
            competicoes: [],
            estadios: [],
            arbitros: [],
            jogadores: [],
            editingJogoId: null,
            csvImportBatch: batch
        },
        document: {
            getElementById: (id) => buttons.get(id) || null
        },
        confirm: () => true,
        showToast: () => {},
        loadBatchGameAtIndex: (idx) => {
            loadedIndexes.push(idx);
            if (context.state.csvImportBatch) context.state.csvImportBatch.currentIndex = idx;
        }
    };

    vm.runInNewContext(
        `${escapeBlock}\n${slicerBlock}\n` +
        'globalThis.exports = { formatBatchGameShortLabel, formatBatchGameFullLabel, getCsvBatchStats, findNextPendingBatchIndex, renderCsvBatchSlicer, renderCsvMissingBanner };',
        context
    );

    return { ...context.exports, state: context.state, slicerEl, bannerEl, buttons, loadedIndexes };
};

const makeBatch = () => ({
    rawText: '',
    format: 'wide',
    currentIndex: 0,
    items: [
        {
            index: 0,
            status: 'pending',
            savedGameId: null,
            parsed: { match: { data: '15/03/1998', dataIso: '1998-03-15', campeonato: 'Campeonato Mineiro', mandante: 'Atlético', visitante: 'Valério', golsMandante: 1, golsVisitante: 1, estadio: 'Mineirão' } }
        },
        {
            index: 1,
            status: 'pending',
            savedGameId: null,
            parsed: { match: { data: '22/03/1998', dataIso: '1998-03-22', campeonato: 'Campeonato Mineiro', mandante: 'Social', visitante: 'Atlético', golsMandante: 0, golsVisitante: 2, estadio: 'Ipatingão' } }
        },
        {
            index: 2,
            status: 'pending',
            savedGameId: null,
            parsed: { match: { data: '29/03/1998', dataIso: '1998-03-29', campeonato: 'Campeonato Mineiro', mandante: 'Ipiranga', visitante: 'Atlético', golsMandante: 3, golsVisitante: 0, estadio: 'JK' } }
        }
    ]
});

test('calcula progresso do slicer e encontra o próximo jogo pendente com wrap-around', () => {
    const batch = makeBatch();
    const h = createSlicerHarness(batch);

    assert.deepEqual({ ...h.getCsvBatchStats(batch) }, { total: 3, saved: 0, skipped: 0, pending: 3, percent: 0 });
    assert.equal(h.findNextPendingBatchIndex(batch, 0), 1);

    batch.items[0].status = 'saved';
    assert.deepEqual({ ...h.getCsvBatchStats(batch) }, { total: 3, saved: 1, skipped: 0, pending: 2, percent: 33 });

    batch.items[2].status = 'saved';
    assert.equal(h.findNextPendingBatchIndex(batch, 2), 1);

    batch.items[1].status = 'saved';
    assert.deepEqual({ ...h.getCsvBatchStats(batch) }, { total: 3, saved: 3, skipped: 0, pending: 0, percent: 100 });
    assert.equal(h.findNextPendingBatchIndex(batch, 1), -1);
});

test('renderCsvBatchSlicer atualiza contadores, barra de progresso, destaque e ação de pular', () => {
    const batch = makeBatch();
    batch.items[0].status = 'saved';
    batch.currentIndex = 1;
    const h = createSlicerHarness(batch, [{ id: 99, data: '1998-03-22' }]);

    h.renderCsvBatchSlicer();

    assert.equal(h.slicerEl.classList.contains('hidden'), false);
    assert.match(h.slicerEl.innerHTML, /Lote CSV: Jogo 2 de 3/);
    assert.match(h.slicerEl.innerHTML, /1 inserido\(s\)/);
    assert.match(h.slicerEl.innerHTML, /2 restante\(s\)/);
    assert.match(h.slicerEl.innerHTML, /width:33%/);
    assert.match(h.slicerEl.innerHTML, /Já existe jogo nesta data/);
    assert.match(h.slicerEl.innerHTML, /15\/03 • Atlético 1x1 Valério/);
    assert.match(h.slicerEl.innerHTML, /22\/03 • Social 0x2 Atlético/);

    // Pular marca item atual como skipped e carrega o próximo pendente (#2)
    h.buttons.get('btn-batch-skip').dispatch('click');
    assert.equal(batch.items[1].status, 'skipped');
    assert.deepEqual(h.loadedIndexes, [2]);
});

test('renderCsvMissingBanner exibe dados ausentes sem forçar preenchimento e oculta quando vazio', () => {
    const h = createSlicerHarness(makeBatch());

    h.renderCsvMissingBanner([
        { campo: 'Estádio', valor: 'JK' },
        { campo: 'Jogador', valor: 'Boideiro' }
    ]);
    assert.equal(h.bannerEl.classList.contains('hidden'), false);
    assert.match(h.bannerEl.innerHTML, /Estádio:/);
    assert.match(h.bannerEl.innerHTML, /Boideiro/);

    h.renderCsvMissingBanner([]);
    assert.equal(h.bannerEl.classList.contains('hidden'), true);
    assert.equal(h.bannerEl.innerHTML, '');
});
