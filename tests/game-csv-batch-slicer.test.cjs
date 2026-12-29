'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const csvImportModule = require('../game-csv-import.js');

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
        value: '',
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
        remove() {},
        dispatch(type) {
            for (const fn of listeners.get(type) || []) fn({ target: this });
        }
    };
};

const createSlicerHarness = (batch, existingJogos = [], extraState = {}) => {
    const escapeBlock = sliceBetween('const escapeCadastroOption = ', 'const getCadastroJogadoresPositions = ');
    const aliasAndResolverBlock = sliceBetween('const CSV_ALIASES_STORAGE_KEY = ', 'const loadBatchGameAtIndex = ');

    const storage = new Map();
    const slicerEl = createFakeEl('csv-batch-slicer');
    const bannerEl = createFakeEl('csv-missing-banner');
    const appendedModals = [];
    const buttons = new Map([
        ['csv-batch-slicer', slicerEl],
        ['csv-missing-banner', bannerEl],
        ['btn-batch-prev', createFakeEl('btn-batch-prev')],
        ['btn-batch-next', createFakeEl('btn-batch-next')],
        ['btn-batch-skip', createFakeEl('btn-batch-skip')],
        ['btn-batch-close', createFakeEl('btn-batch-close')],
        ['btn-csv-missing-close', createFakeEl('btn-csv-missing-close')],
        ['btn-csv-open-resolver', createFakeEl('btn-csv-open-resolver')],
        ['btn-csv-revalidate', createFakeEl('btn-csv-revalidate')]
    ]);

    const loadedIndexes = [];
    const context = {
        ...csvImportModule,
        state: {
            jogos: existingJogos,
            adversarios: extraState.adversarios || [],
            competicoes: extraState.competicoes || [],
            estadios: extraState.estadios || [],
            arbitros: extraState.arbitros || [],
            jogadores: extraState.jogadores || [],
            editingJogoId: null,
            csvImportBatch: batch,
            currentCsvResolution: extraState.currentCsvResolution || null,
            csvImportAliases: null
        },
        localStorage: {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v))
        },
        document: {
            getElementById: (id) => {
                if (id === 'csv-missing-resolver-modal') return appendedModals[appendedModals.length - 1] || null;
                return buttons.get(id) || null;
            },
            createElement: () => {
                const el = createFakeEl();
                el.remove = () => {
                    const idx = appendedModals.indexOf(el);
                    if (idx >= 0) appendedModals.splice(idx, 1);
                };
                return el;
            },
            body: {
                appendChild: (el) => appendedModals.push(el)
            }
        },
        confirm: () => true,
        showToast: () => {},
        DEFAULT_PLAYER_PHOTO: 'placeholder',
        loadBatchGameAtIndex: (idx) => {
            loadedIndexes.push(idx);
            if (context.state.csvImportBatch) context.state.csvImportBatch.currentIndex = idx;
        }
    };

    vm.runInNewContext(
        `${escapeBlock}\n${aliasAndResolverBlock}\n` +
        'globalThis.exports = { loadCsvAliases, saveCsvAlias, getCsvAliases, getCsvMissingItemsForBlock, getCsvLinkCandidates, formatBatchGameShortLabel, formatBatchGameFullLabel, getCsvBatchStats, findNextPendingBatchIndex, renderCsvBatchSlicer, renderCsvMissingBanner, openCsvMissingResolverModal, maybePromptCsvMissingForBlock };',
        context
    );

    return { ...context.exports, state: context.state, slicerEl, bannerEl, buttons, loadedIndexes, storage, appendedModals };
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

test('salva e recarrega vínculos (aliases) no localStorage e separa pendências por etapa do formulário', () => {
    const h = createSlicerHarness(makeBatch(), [], {
        jogadores: [
            { id: 1, nome_guerra: 'Paulo César', posicao: 'Goleiro', temporada: '1996' },
            { id: 2, nome_guerra: 'Carlos Alberto', posicao: 'Zagueiro', temporada: '1996' },
            { id: 3, nome_guerra: 'Hulk', posicao: 'Atacante', temporada: '2026' }
        ]
    });

    assert.equal(h.saveCsvAlias('jogadores', 'Paulo César Borges', 'Paulo César'), true);
    assert.equal(h.saveCsvAlias('estadios', 'JK', 'Estádio Juscelino Kubitschek'), true);
    const reloaded = h.loadCsvAliases();
    assert.equal(reloaded.jogadores['paulo cesar borges'], 'Paulo César');
    assert.equal(reloaded.estadios.jk, 'Estádio Juscelino Kubitschek');

    const missing = [
        { campo: 'Estádio', valor: 'JK' },
        { campo: 'Visitante', valor: 'Valério' },
        { campo: 'Árbitro', valor: 'Fulano' },
        { campo: 'Técnico adversário', valor: 'Geraldinho' },
        { campo: 'Jogador', valor: 'Carlos' },
        { campo: 'Jogador', valor: 'David' }
    ];
    assert.deepEqual(Array.from(h.getCsvMissingItemsForBlock(missing, 1).map(m => m.campo)), ['Estádio', 'Visitante']);
    assert.deepEqual(Array.from(h.getCsvMissingItemsForBlock(missing, 2).map(m => m.campo)), ['Árbitro', 'Técnico adversário']);
    assert.deepEqual(Array.from(h.getCsvMissingItemsForBlock(missing, 5).map(m => m.valor)), ['Carlos', 'David']);

    // Candidatos de jogadores respeitam a temporada do jogo
    const candidates1996 = Array.from(h.getCsvLinkCandidates('jogadores', '1996').map(c => c.value));
    assert.deepEqual(candidates1996, ['Carlos Alberto', 'Paulo César']);
});

test('abre pop-up automaticamente ao entrar na etapa 5 com jogadores não identificados e não repete na mesma etapa', () => {
    const resolution = {
        parsed: {},
        resolved: {
            match: { temporada: '1996' },
            skippedPlayers: [
                { jogador: 'Carlos', titular: true, substituido: false },
                { jogador: 'David', titular: false, substituido: false }
            ],
            missing: [
                { campo: 'Estádio', valor: 'JK' },
                { campo: 'Jogador', valor: 'Carlos' },
                { campo: 'Jogador', valor: 'David' }
            ]
        },
        promptedBlocks: new Set(),
        manuallyResolved: new Set()
    };

    const h = createSlicerHarness(makeBatch(), [], {
        currentCsvResolution: resolution,
        jogadores: [{ id: 1, nome_guerra: 'Carlos Alberto', posicao: 'Zagueiro', temporada: '1996' }]
    });

    // Etapa 3 (Pênaltis) não tem pendências -> não abre modal
    assert.equal(h.maybePromptCsvMissingForBlock(3), false);
    assert.equal(h.appendedModals.length, 0);

    // Etapa 5 (Escalação) abre modal com Carlos e David (e botões Vincular / Cadastrar)
    assert.equal(h.maybePromptCsvMissingForBlock(5), true);
    assert.equal(h.appendedModals.length, 1);
    const modalHtml = h.appendedModals[0].innerHTML;
    assert.match(modalHtml, /Jogadores não identificados na Escalação \(2\)/);
    assert.match(modalHtml, /Carlos/);
    assert.match(modalHtml, /David/);
    assert.match(modalHtml, /Vincular/);
    assert.match(modalHtml, /Cadastrar/);

    // Reentrar na etapa 5 não dispara pop-up duplicado automaticamente
    assert.equal(h.maybePromptCsvMissingForBlock(5), false);
});

test('openQuickAddModal não autopreenche nem vincula dados de outro jogador homônimo pelo nome de guerra', () => {
    const escapeBlock = sliceBetween('const escapeCadastroOption = ', 'const getCadastroJogadoresPositions = ');
    const quickAddBlock = sliceBetween('const openQuickAddModal = ', 'window.saveQuickAdd = ');
    const appended = [];
    const context = {
        window: {},
        state: {
            fixedSeason: '1997',
            jogadores: [
                {
                    id: 99,
                    id_jogador: 99,
                    nome_completo: 'Carlos Alberto Carvalho da Silva Júnior',
                    nome_guerra: 'Carlos',
                    posicao: 'Atacante',
                    temporada: '2015',
                    nascimento: '1995-08-15',
                    nacionalidade: 'Brasil',
                    foto: 'https://example.com/carlos-2015.png'
                }
            ]
        },
        requireAdmin: () => true,
        setupPasteHandler: () => {},
        setupAutocomplete: () => {},
        document: {
            getElementById: () => null,
            createElement: () => ({ id: '', className: '', style: {}, innerHTML: '' }),
            body: { appendChild: (el) => appended.push(el) }
        }
    };

    vm.runInNewContext(`${escapeBlock}\n${quickAddBlock}\nglobalThis.openQuickAddModal = openQuickAddModal;`, context);
    context.openQuickAddModal('jogadores', 'Carlos', null, { temporada: '1997' });

    assert.equal(appended.length, 1);
    const html = appended[0].innerHTML;
    assert.match(html, /id="qa-nome-guerra"[^>]*value="Carlos"/);
    assert.match(html, /id="qa-temporada"[^>]*value="1997"/);
    assert.doesNotMatch(html, /Carlos Alberto Carvalho/);
    assert.doesNotMatch(html, /1995-08-15/);
    assert.doesNotMatch(html, /carlos-2015\.png/);
    assert.doesNotMatch(html, /value="Atacante"\s+selected/);
});

test('applyResolvedGameCsvToForm marca checkboxes Não identificado/Não identificada quando público ou renda não vêm no CSV', () => {
    const applyBlock = sliceBetween('const setFormattedPublicoInput = ', 'const applyGameCsvImportAndAdvance = ');
    const makeInput = (id) => {
        const el = {
            id,
            value: '',
            checked: false,
            disabled: false,
            dataset: {},
            innerHTML: '',
            parentElement: { classList: { remove() {}, add() {}, toggle() {} } },
            lastElementChild: null,
            _changes: 0,
            dispatchEvent(ev) {
                if (ev.type === 'change') {
                    this._changes++;
                    if (typeof this.onchange === 'function') this.onchange();
                }
            }
        };
        return el;
    };

    const els = Object.fromEntries([
        'game-temporada', 'game-data', 'game-campeonato', 'game-estadio', 'game-estadio-estado', 'game-estadio-pais',
        'game-casa', 'game-fora', 'game-gols-casa', 'game-gols-fora',
        'game-arbitro', 'game-arb-ni', 'game-arbitro-federacao',
        'game-publico', 'game-pub-ni', 'game-renda', 'game-ren-ni',
        'game-tecnico-galo', 'game-tecnico-adv', 'lineup-galo-body'
    ].map(id => [id, makeInput(id)]));

    // Simula setupNIToggle nos checkboxes
    const bindNi = (ckId, inpId) => {
        els[ckId].onchange = () => {
            els[inpId].disabled = els[ckId].checked;
            if (els[ckId].checked) els[inpId].value = '';
        };
    };
    bindNi('game-pub-ni', 'game-publico');
    bindNi('game-ren-ni', 'game-renda');

    const context = {
        Event: class Event { constructor(type) { this.type = type; } },
        state: { csvImportTeamsLocked: false },
        document: {
            getElementById: (id) => els[id] || null,
            querySelector: () => null
        },
        formatPublico: (v) => Number(v).toLocaleString('pt-BR'),
        formatRenda: (v) => String(v),
        updateGameClubCrest: () => {},
        updateGameStadiumPhoto: () => {},
        updateRefereeInfo: () => {},
        addLineupRow: () => {},
        syncLineupSubstitutionsFromEntries: () => {},
        syncFirstLineupGoalsConceded: () => {},
        DEFAULT_PLAYER_PHOTO: 'placeholder'
    };

    vm.runInNewContext(`${applyBlock}\nglobalThis.applyResolvedGameCsvToForm = applyResolvedGameCsvToForm;`, context);

    // Cenário 1: Público presente (1511), Renda ausente (null)
    context.applyResolvedGameCsvToForm({
        match: { temporada: '1997', dataIso: '1997-01-26', publico: 1511, renda: null, hasExplicitSubstitutions: true },
        players: []
    });
    assert.equal(els['game-pub-ni'].checked, false);
    assert.equal(els['game-publico'].disabled, false);
    assert.equal(els['game-publico'].value, '1.511');
    assert.equal(els['game-ren-ni'].checked, true);
    assert.equal(els['game-renda'].disabled, true);
    assert.equal(els['game-renda'].value, '');

    // Cenário 2: Público e Renda ausentes (null)
    context.applyResolvedGameCsvToForm({
        match: { temporada: '1998', dataIso: '1998-11-07', publico: null, renda: null, hasExplicitSubstitutions: true },
        players: []
    });
    assert.equal(els['game-pub-ni'].checked, true);
    assert.equal(els['game-publico'].disabled, true);
    assert.equal(els['game-publico'].value, '');
    assert.equal(els['game-ren-ni'].checked, true);
    assert.equal(els['game-renda'].disabled, true);
    assert.equal(els['game-renda'].value, '');
});
