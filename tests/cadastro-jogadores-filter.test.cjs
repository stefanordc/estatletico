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

const createFakeElement = (id = '', initialValue = '') => {
    const listeners = new Map();
    return {
        id,
        value: initialValue,
        checked: false,
        disabled: false,
        innerHTML: '',
        textContent: '',
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        dispatch(type, extra = {}) {
            const event = { target: this, preventDefault() {}, ...extra };
            for (const fn of listeners.get(type) || []) fn(event);
        }
    };
};

const createHarness = (jogadores, adversarios = []) => {
    const helperBlock = sliceBetween('const CADASTRO_JOGADORES_POSICOES = ', '// ELENCO FUNCTIONS');
    const searchBlock = sliceBetween('const handleSearch = ', 'const setupPasteHandler = ');
    const realtimeBlock = sliceBetween('const renderChangedCadastroIfVisible = ', 'const enrichJogos = ');

    const elements = new Map();
    const registerEl = (id, value = '') => {
        const el = createFakeElement(id, value);
        elements.set(id, el);
        return el;
    };

    const tabContent = {
        _html: '',
        get innerHTML() {
            return this._html;
        },
        set innerHTML(html) {
            this._html = html;
            elements.clear();
            const searchMatch = html.match(/id="search-input"[^>]*value="([^"]*)"/);
            const tempInputMatch = html.match(/id="cad-filter-temporada"[^>]*value="([^"]*)"/);
            const selectedPos = html.match(/id="cad-filter-posicao"[\s\S]*?<option value="([^"]*)" selected/);
            const clearDisabled = /id="cad-jogadores-clear-filters"[^>]*disabled/.test(html);
            const countMatch = html.match(/id="cadastros-jogadores-count">([^<]*)</);
            const tbodyMatch = html.match(/<tbody id="table-body-jogadores">([\s\S]*?)<\/tbody>/);

            registerEl('form-jogadores');
            registerEl('fix-season');
            registerEl('input-temporada', '2026');
            registerEl('input-fora-do-elenco');
            registerEl('cad-filter-temporada', tempInputMatch ? tempInputMatch[1] : '');
            registerEl('cad-filter-posicao', selectedPos ? selectedPos[1] : '');
            registerEl('search-input', searchMatch ? searchMatch[1] : '');
            const clearBtn = registerEl('cad-jogadores-clear-filters');
            clearBtn.disabled = clearDisabled;
            const countEl = registerEl('cadastros-jogadores-count');
            countEl.textContent = countMatch ? countMatch[1] : '';
            const tbodyEl = registerEl('table-body-jogadores');
            tbodyEl.innerHTML = tbodyMatch ? tbodyMatch[1] : '';
        }
    };

    const context = {
        tabContent,
        state: {
            jogadores: jogadores.map(j => ({ ...j })),
            adversarios: adversarios.map(a => ({ ...a })),
            editingId: null,
            fixedSeason: '2026',
            isSeasonFixed: false,
            isFormActive: false,
            cadastroJogadoresFilters: { search: '', temporada: '', posicao: '' }
        },
        window: { location: { hash: '#cadastros/jogadores' } },
        localStorage: { setItem() {}, getItem() { return null; } },
        document: {
            getElementById: (id) => elements.get(id) || null
        },
        isAdmin: () => true,
        calculateAgeAtEndOfYear: () => 28,
        setupPasteHandler: () => {},
        setupAutofillHandler: () => {},
        saveData: () => {},
        renderTab: () => {},
        showToast: () => {},
        scheduleInputRender: (_key, fn) => fn()
    };

    vm.runInNewContext(
        `${helperBlock}\n${searchBlock}\n${realtimeBlock}\n` +
        'globalThis.exports = { getCadastroJogadoresPositions, getFilteredCadastroRows, renderTableRows, renderJogadores, updateCadastroJogadoresList, refreshCadastroJogadoresFilterOptions, renderChangedCadastroIfVisible };',
        context
    );

    return { ...context.exports, state: context.state, elements, tabContent, window: context.window };
};

const sampleJogadores = [
    { id: 1, nome_completo: 'Givanildo Vieira de Sousa', nome_guerra: 'Hulk', posicao: 'Atacante', temporada: '2026', nascimento: '1986-07-25', foto: 'data:image/png;base64,FAKEBASE64DATA' },
    { id: 2, nome_completo: 'Givanildo Vieira de Sousa', nome_guerra: 'Hulk', posicao: 'Atacante', temporada: '2025', nascimento: '1986-07-25', foto: 'https://example.com/hulk.png' },
    { id: 3, nome_completo: 'Everson Felipe Marques Pires', nome_guerra: 'Everson', posicao: 'Goleiro', temporada: '2026', nascimento: '1990-07-22', foto: 'https://example.com/everson.png' },
    { id: 4, nome_completo: 'Gustavo Henrique Furtado Scarpa', nome_guerra: 'Gustavo Scarpa', posicao: 'Meia', temporada: '2025', nascimento: '1994-01-05', foto: 'https://example.com/scarpa.png' },
    { id: 5, nome_completo: 'Reinaldo Lima', nome_guerra: 'Reinaldo', posicao: 'Atacante', temporada: '1977', nascimento: '1957-01-11', foto: 'https://example.com/reinaldo.png' }
];

test('preserva posições padrão e posições extras cadastradas', () => {
    const h = createHarness([
        ...sampleJogadores,
        { id: 6, nome_guerra: 'Fulano', posicao: 'Ponta-Esquerda', temporada: '1999' }
    ]);

    const positions = Array.from(h.getCadastroJogadoresPositions());
    assert.ok(positions.includes('Goleiro'));
    assert.ok(positions.includes('Atacante'));
    assert.ok(positions.includes('Técnico'));
    assert.equal(positions[positions.length - 1], 'Ponta-Esquerda');
});

test('filtra jogadores conforme a temporada é digitada, combinando com posição e busca sem falso positivo em foto base64', () => {
    const h = createHarness(sampleJogadores);

    // Digitação parcial da temporada ("202" casa com 2025 e 2026, não 1977)
    const parcial202 = h.getFilteredCadastroRows('jogadores', '', { temporada: '202', posicao: '' });
    assert.deepEqual(Array.from(parcial202.map(j => j.id)), [3, 4, 1, 2]);

    // Temporada completa ("2026")
    const only2026 = h.getFilteredCadastroRows('jogadores', '', { temporada: '2026', posicao: '' });
    assert.deepEqual(Array.from(only2026.map(j => j.id)), [3, 1]);

    // Somente posição
    const onlyAtacante = h.getFilteredCadastroRows('jogadores', '', { temporada: '', posicao: 'Atacante' });
    assert.deepEqual(Array.from(onlyAtacante.map(j => j.id)), [1, 2, 5]);

    // Temporada parcial + posição
    const atacantesAnos2020 = h.getFilteredCadastroRows('jogadores', '', { temporada: '202', posicao: 'Atacante' });
    assert.deepEqual(Array.from(atacantesAnos2020.map(j => j.id)), [1, 2]);

    // Temporada + posição + busca textual
    const buscaHulk2025 = h.getFilteredCadastroRows('jogadores', 'givanildo', { temporada: '2025', posicao: 'Atacante' });
    assert.deepEqual(Array.from(buscaHulk2025.map(j => j.id)), [2]);

    // Não dá falso positivo no conteúdo base64 da foto
    const buscaFoto = h.getFilteredCadastroRows('jogadores', 'FAKEBASE64DATA', { temporada: '', posicao: '' });
    assert.deepEqual(Array.from(buscaFoto), []);
});

test('renderJogadores usa input digitável para temporada e filtra em tempo real com posição, busca e botão limpar', () => {
    const h = createHarness(sampleJogadores);
    h.renderJogadores();

    assert.match(h.tabContent.innerHTML, /<input[^>]+id="cad-filter-temporada"/);
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (5)');
    assert.equal(h.elements.get('cad-jogadores-clear-filters').disabled, true);

    // Digita "19" -> filtra imediatamente para 1977
    const tempInput = h.elements.get('cad-filter-temporada');
    tempInput.value = '19';
    tempInput.dispatch('input');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (1 de 5)');
    assert.equal(h.elements.get('cad-jogadores-clear-filters').disabled, false);
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Reinaldo/);
    assert.doesNotMatch(h.elements.get('table-body-jogadores').innerHTML, /Everson/);

    // Digita "2026" -> filtra para 2026
    tempInput.value = '2026';
    tempInput.dispatch('input');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (2 de 5)');
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Everson/);
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Hulk/);

    // Combina com posição Atacante
    const posSelect = h.elements.get('cad-filter-posicao');
    posSelect.value = 'Atacante';
    posSelect.dispatch('change');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (1 de 5)');
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Hulk/);
    assert.doesNotMatch(h.elements.get('table-body-jogadores').innerHTML, /Everson/);

    // Combina com busca sem resultado
    const searchInput = h.elements.get('search-input');
    searchInput.value = 'Scarpa';
    searchInput.dispatch('input');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (0 de 5)');
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Nenhum registro/);

    // Limpar filtros restaura tudo
    h.elements.get('cad-jogadores-clear-filters').dispatch('click');
    assert.deepEqual({ ...h.state.cadastroJogadoresFilters }, { search: '', temporada: '', posicao: '' });
    assert.equal(h.elements.get('cad-filter-temporada').value, '');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (5)');
    assert.equal(h.elements.get('cad-jogadores-clear-filters').disabled, true);
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Reinaldo/);
});

test('mantém os filtros ativos ao re-renderizar a aba e em atualizações em segundo plano', () => {
    const h = createHarness(sampleJogadores);
    h.renderJogadores();

    const tempInput = h.elements.get('cad-filter-temporada');
    tempInput.value = '2025';
    tempInput.dispatch('input');

    const posSelect = h.elements.get('cad-filter-posicao');
    posSelect.value = 'Meia';
    posSelect.dispatch('change');

    // Simula re-render após salvar/editar/excluir
    h.renderJogadores();
    assert.equal(h.elements.get('cad-filter-temporada').value, '2025');
    assert.equal(h.elements.get('cad-filter-posicao').value, 'Meia');
    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (1 de 5)');
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Gustavo Scarpa/);

    // Simula chegada de novos registros em segundo plano (realtime/sync)
    h.state.jogadores.push(
        { id: 7, nome_completo: 'Igor Gomes', nome_guerra: 'Igor Gomes', posicao: 'Meia', temporada: '2025', nascimento: '1999-03-17', foto: '' },
        { id: 8, nome_completo: 'Dadá Maravilha', nome_guerra: 'Dadá', posicao: 'Atacante', temporada: '1971', nascimento: '1946-03-04', foto: '' }
    );
    h.renderChangedCadastroIfVisible('jogadores');

    assert.equal(h.elements.get('cadastros-jogadores-count').textContent, 'Jogadores (2 de 7)');
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Gustavo Scarpa/);
    assert.match(h.elements.get('table-body-jogadores').innerHTML, /Igor Gomes/);
    assert.doesNotMatch(h.elements.get('table-body-jogadores').innerHTML, /Dadá/);
    assert.equal(h.elements.get('cad-filter-temporada').value, '2025');
});

test('não altera o comportamento da busca nas outras abas de cadastros', () => {
    const h = createHarness(sampleJogadores, [
        { id: 10, clube: 'Flamengo', estado: 'RJ', pais: 'Brasil', escudo: '' },
        { id: 11, clube: 'Cruzeiro', estado: 'MG', pais: 'Brasil', escudo: '' }
    ]);

    const html = h.renderTableRows('adversarios', 'flamengo');
    assert.match(html, /Flamengo/);
    assert.doesNotMatch(html, /Cruzeiro/);
});

test('encontra técnicos cadastrados na listagem por múltiplos termos entre campos, sem acento e com pontuação', () => {
    const h = createHarness([
        ...sampleJogadores,
        { id: 20, nome_completo: 'Antonio Ricardo Mohamed Matijevich', nome_guerra: 'El Turco', posicao: 'Técnico', temporada: '2022', nascimento: '1970-04-02', foto: '' },
        { id: 21, nome_completo: 'Telê Santana da Silva', nome_guerra: 'Telê Santana', posicao: 'Tecnico', temporada: '1971', nascimento: '1931-07-26', foto: '' }
    ]);

    // Busca "Turco Mohamed" encontra registro onde "El Turco" está em nome_guerra e "Mohamed" em nome_completo
    const turco = h.getFilteredCadastroRows('jogadores', 'Turco Mohamed', { temporada: '', posicao: '' });
    assert.deepEqual(Array.from(turco.map(j => j.id)), [20]);

    // Busca "tecnico" sem acento encontra ambos os técnicos (com e sem acento na posição)
    const tecnicosBusca = h.getFilteredCadastroRows('jogadores', 'tecnico', { temporada: '', posicao: '' });
    assert.deepEqual(Array.from(tecnicosBusca.map(j => j.id)), [20, 21]);

    // Filtro de posição "Técnico" encontra ambos (inclusive posição sem acento)
    const tecnicosPos = h.getFilteredCadastroRows('jogadores', '', { temporada: '', posicao: 'Técnico' });
    assert.deepEqual(Array.from(tecnicosPos.map(j => j.id)), [20, 21]);

    // Busca sem acento "Tele Santana" encontra "Telê Santana"
    const tele = h.getFilteredCadastroRows('jogadores', 'Tele Santana', { temporada: '', posicao: '' });
    assert.deepEqual(Array.from(tele.map(j => j.id)), [21]);
});

test('renderTableRows usa placeholder SVG limpo (sem via.placeholder.com) e hydrateCadastroMediaImages atualiza a foto assim que requestMedia resolve', async () => {
    const helperBlock = sliceBetween('const CADASTRO_JOGADORES_POSICOES = ', '// ELENCO FUNCTIONS');
    let resolvePhoto;
    const photoPromise = new Promise(r => { resolvePhoto = r; });

    const imgEl = {
        src: '',
        isConnected: true,
        dataset: { mediaTable: 'jogadores', mediaId: '999', mediaPending: 'true' },
        removeAttribute(name) {
            if (name === 'data-media-pending') delete this.dataset.mediaPending;
        }
    };
    const fakeTbody = {
        querySelectorAll: (sel) => sel === 'img[data-media-pending="true"]' ? [imgEl] : []
    };

    const rowWithLazyGetter = {
        id: 999,
        nome_completo: 'Antonio Ricardo Mohamed Matijevich',
        nome_guerra: 'Antônio Mohamed',
        posicao: 'Técnico',
        temporada: '2022',
        nascimento: '1970-04-02'
    };
    let getterCalled = 0;
    Object.defineProperty(rowWithLazyGetter, 'foto', {
        configurable: true,
        enumerable: false,
        get() { getterCalled++; return 'https://via.placeholder.com/150'; }
    });

    const context = {
        state: {
            jogadores: [rowWithLazyGetter],
            cadastroJogadoresFilters: { search: '', temporada: '', posicao: '' }
        },
        window: {
            EstatleticoSync: {
                MEDIA_COLUMN: { jogadores: 'foto' },
                mediaKey: (t, id) => `${t}:${id}`
            }
        },
        mediaValues: new Map(),
        isAdmin: () => true,
        calculateAgeAtEndOfYear: () => 52,
        requestMedia: (table, id) => {
            if (table === 'jogadores' && String(id) === '999') return photoPromise;
            return Promise.resolve('');
        }
    };

    vm.runInNewContext(`${helperBlock}\nglobalThis.exports = { renderTableRows, hydrateCadastroMediaImages };`, context);

    const html = context.exports.renderTableRows('jogadores', 'moham', { temporada: '', posicao: 'Técnico' });
    assert.equal(getterCalled, 0, 'Não deve disparar getter síncrono para todas as linhas durante a montagem do HTML');
    assert.doesNotMatch(html, /via\.placeholder\.com/);
    assert.match(html, /data-media-table="jogadores" data-media-id="999" data-media-pending="true"/);

    context.exports.hydrateCadastroMediaImages(fakeTbody);
    resolvePhoto('data:image/jpeg;base64,MOHAMEDPHOTO');
    await photoPromise;
    await new Promise(r => setTimeout(r, 0));

    assert.equal(imgEl.src, 'data:image/jpeg;base64,MOHAMEDPHOTO');
    assert.equal(imgEl.dataset.mediaPending, undefined);
});
