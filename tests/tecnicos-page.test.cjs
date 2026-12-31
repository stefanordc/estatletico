'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

const sliceBetween = (startMarker, endMarker) => {
    const start = appSource.indexOf(startMarker);
    assert.notEqual(start, -1, `Marcador inicial não encontrado: ${startMarker}`);
    const end = appSource.indexOf(endMarker, start);
    assert.notEqual(end, -1, `Marcador final não encontrado: ${endMarker}`);
    return appSource.slice(start, end);
};

test('menu lateral inclui Técnicos imediatamente abaixo de Adversários e tabela possui todas as 18 colunas', () => {
    const dom = new JSDOM(indexHtml);
    const doc = dom.window.document;

    const navPages = Array.from(doc.querySelectorAll('.nav-item'), item => item.dataset.page);
    const advIdx = navPages.indexOf('adversarios');
    assert.notEqual(advIdx, -1);
    assert.equal(navPages[advIdx + 1], 'tecnicos');
    assert.equal(doc.querySelector('.nav-item[data-page="tecnicos"] span').textContent.trim(), 'Técnicos');

    // Filtros exigidos (Temporada mín/máx, Campeonato e Técnico são campos digitáveis)
    assert.equal(doc.getElementById('tec-filter-temporada-min').tagName, 'INPUT');
    assert.equal(doc.getElementById('tec-filter-temporada-max').tagName, 'INPUT');
    assert.equal(doc.getElementById('tec-filter-campeonato').tagName, 'INPUT');
    assert.equal(doc.getElementById('tec-filter-tecnico').tagName, 'INPUT');
    assert.ok(doc.getElementById('tec-filter-periodo-min'));
    assert.ok(doc.getElementById('tec-filter-periodo-max'));
    const unitSelect = doc.getElementById('tec-filter-periodo-unidade');
    assert.ok(unitSelect);
    assert.deepEqual(
        Array.from(unitSelect.options).map(opt => opt.textContent.trim()),
        ['Meses', 'Anos']
    );

    // Cards KPI exigidos
    assert.ok(doc.getElementById('tec-kpi-total'));
    assert.ok(doc.getElementById('tec-kpi-tempo-medio'));
    assert.ok(doc.getElementById('tec-kpi-um-ano-mais'));
    assert.ok(doc.getElementById('tec-kpi-maior-duracao'));

    // 18 colunas na ordem solicitada
    const headers = Array.from(doc.querySelectorAll('#table-tecnicos-atletico thead th')).map(th => th.textContent.trim());
    assert.equal(headers.length, 18);
    assert.deepEqual(headers, [
        'Posição',
        'Foto',
        'Técnico',
        'Meses',
        'Anos',
        'Temp. Inicial',
        'Temp. Final',
        'Jogos',
        'Vitórias',
        'Empates',
        'GM',
        'GS',
        'SG',
        'Aprov.',
        'CS',
        'CG',
        'Méd. GM',
        'Méd. GS'
    ]);

    dom.window.close();
});

test('aba #estatisticas/tecnicos renderiza dados imediatamente na primeira abertura sem ficar vazia', () => {
    const dom = new JSDOM(`
        <input id="stt-filter-temporada-de" type="number">
        <input id="stt-filter-temporada-ate" type="number">
        <div id="stt-multi-campeonato" class="multi-select-container"></div>
        <div id="stt-multi-tecnico" class="multi-select-container"></div>
        <div id="stt-multi-tipo" class="multi-select-container"></div>
        <div id="stats-content-container"></div>
    `, { runScripts: 'outside-only' });

    const normalizeBlock = sliceBetween('const normalizeString = ', 'const parseCurrency = ');
    const isAtleticoBlock = sliceBetween('const isAtletico = ', 'const isUsableMediaSrc = ');
    const multiSelectBlock = sliceBetween('// --- Multi-Select Logic ---', '// UI Elements');
    const renderTecBlock = sliceBetween('const renderAtleticoTecnicos = ', 'const showAtleticoTecnicoDetail = ');

    dom.window.eval(`
        const state = {
            sortConfig: { column: null, direction: 'asc', tableId: null },
            atleTecPage: 1,
            statsMultiFilters: { coletivas: [], porFase: [], individuais: [], tecnicos: [] },
            competicoes: [
                { campeonato: 'Brasileiro', tipo: 'Nacional' },
                { campeonato: 'Mineiro', tipo: 'Regional' }
            ],
            jogos: [
                { id: 1, temporada: '2021', data: '2021-05-01', campeonato: 'Brasileiro', casa: 'Atlético', fora: 'Flamengo', golsCasa: 2, golsFora: 0, tecnicoGalo: 'Cuca' },
                { id: 2, temporada: '2021', data: '2021-05-08', campeonato: 'Mineiro', casa: 'Cruzeiro', fora: 'Atlético', golsCasa: 0, golsFora: 1, tecnicoGalo: 'Cuca' },
                { id: 3, temporada: '2024', data: '2024-04-10', campeonato: 'Brasileiro', casa: 'Atlético', fora: 'Palmeiras', golsCasa: 1, golsFora: 1, tecnicoGalo: 'Gabriel Milito' }
            ]
        };
        const renderTableLegend = () => '';
        const scheduleInputRender = (_k, fn) => fn();
        const sortInternal = rows => rows;
        ${normalizeBlock}
        ${isAtleticoBlock}
        ${multiSelectBlock}
        ${renderTecBlock}
        window.renderTec = () => renderAtleticoTecnicos(document.getElementById('stats-content-container'));
    `);

    dom.window.renderTec();

    const rows = dom.window.document.querySelectorAll('#table-atletico-tecnicos tbody tr');
    assert.equal(rows.length, 2, 'Deve exibir ambos os técnicos na primeira renderização');
    assert.equal(rows[0].cells[0].textContent.trim(), 'Cuca');
    assert.equal(rows[0].cells[1].textContent.trim(), '2');
    assert.equal(rows[0].cells[2].textContent.trim(), '2');
    assert.equal(rows[0].cells[8].textContent.trim(), '100.00%');
    assert.equal(rows[0].cells[9].textContent.trim(), '2'); // CS
    assert.equal(rows[1].cells[0].textContent.trim(), 'Gabriel Milito');
    assert.equal(dom.window.document.querySelector('#stt-multi-tecnico .multi-select-summary').textContent.trim(), 'Todos selecionados');

    dom.window.close();
});

test('página Técnicos separa passagens individuais, descarta interinos (<= 3 jogos), calcula tempo e aplica filtros', async () => {
    const dom = new JSDOM(indexHtml, { runScripts: 'outside-only' });

    const normalizeBlock = sliceBetween('const normalizeString = ', 'const parseCurrency = ');
    const isAtleticoBlock = sliceBetween('const isAtletico = ', 'const getClubCrest = ');
    const sortBlock = sliceBetween('function sortInternal(', 'function sortTable(');
    const tecnicosBlock = sliceBetween(
        '// PÁGINA DEDICADA: TÉCNICOS DO ATLÉTICO',
        'let advModalPage = 1;'
    );

    const makeGames = (coach, dates, campeonato = 'Brasileiro', score = [2, 0]) =>
        dates.map((data, idx) => ({
            id: `${coach}-${data}-${idx}`,
            temporada: data.slice(0, 4),
            data,
            campeonato,
            casa: 'Atlético',
            fora: 'Adversário',
            golsCasa: score[0],
            golsFora: score[1],
            tecnicoGalo: coach
        }));

    // Cuca 1ª passagem: 5 jogos em 2012-2013 (01/01/2012 a 01/01/2013 = 366 dias -> ~12.0 meses / 1.00 ano),
    // com 1 jogo de interino por suspensão no meio (não deve quebrar a 1ª passagem!)
    const cuca1PartA = makeGames('Cuca', ['2012-01-01', '2012-03-01', '2012-05-01', '2012-07-01'], 'Brasileiro', [2, 0]);
    const suspensao = makeGames('Eder Aleixo', ['2012-07-10'], 'Brasileiro', [1, 1]);
    const cuca1PartB = makeGames('Cuca', ['2012-07-15', '2012-09-01', '2012-11-01', '2013-01-01'], 'Libertadores', [1, 0]);

    // Interino entre técnicos: exatamente 3 jogos (deve ser desconsiderado!)
    const interino3 = makeGames('Lucas Gonçalves', ['2013-02-01', '2013-02-08', '2013-02-15'], 'Mineiro', [1, 0]);

    // Outro técnico: 4 jogos (2014) -> separa 1ª e 2ª passagem do Cuca
    const levir = makeGames('Levir Culpi', ['2014-05-01', '2014-06-01', '2014-07-01', '2014-08-01'], 'Brasileiro', [0, 1]);

    // Mesmo interino mais tarde com 2 jogos (deve continuar desconsiderado!)
    const interino2 = makeGames('Lucas Gonçalves', ['2020-02-01', '2020-02-08'], 'Mineiro', [2, 0]);

    // Cuca 2ª passagem: 4 jogos em 2021 (01/03/2021 a 01/09/2021 = 184 dias -> ~6.0 meses / 0.50 ano)
    const cuca2 = makeGames('Cuca', ['2021-03-01', '2021-05-01', '2021-07-01', '2021-09-01'], 'Brasileiro', [3, 1]);

    const allJogos = [...cuca1PartA, ...suspensao, ...cuca1PartB, ...interino3, ...levir, ...interino2, ...cuca2]
        .map((g, i) => ({ ...g, id: i + 1 }));

    let resolveCucaPhoto;
    const cucaPhotoPromise = new Promise(r => { resolveCucaPhoto = r; });

    dom.window.eval(`
        const DEFAULT_PLAYER_PHOTO = 'https://via.placeholder.com/150';
        const DEFAULT_REF_PHOTO = 'https://via.placeholder.com/150';
        const DEFAULT_CLUB_PHOTO = 'https://via.placeholder.com/100';
        const state = {
            sortConfig: { column: null, direction: 'asc', tableId: null },
            tecnicosPage: 1,
            jogos: ${JSON.stringify(allJogos)},
            jogadores: [
                { id: 501, nome_guerra: 'Cuca', posicao: 'Técnico', temporada: '2021', foto: 'https://via.placeholder.com/150' },
                { id: 502, nome_guerra: 'Levir Culpi', posicao: 'Técnico', temporada: '2014', foto: 'data:image/png;base64,LEVIRPHOTO' }
            ]
        };
        window.EstatleticoSync = { MEDIA_COLUMN: { jogadores: 'foto' } };
        const parseCurrency = v => parseFloat(String(v).replace(/[^\\d.-]/g, '')) || 0;
        const renderTableLegend = () => '<div class="table-legend">Legenda</div>';
        const setupAutocomplete = () => {};
        const scheduleInputRender = (_k, fn) => fn();
        window.__photoPromise = null;
        const requestMedia = (table, id) => {
            if (table === 'jogadores' && id === 501) return window.__photoPromise;
            return Promise.resolve('');
        };
        ${normalizeBlock}
        ${isAtleticoBlock}
        ${sortBlock}
        ${tecnicosBlock}
        window.__api = { state, findCoachPhotoCandidates, calculateCoachTenure, buildAtleticoCoachStints, filterAndAggregateCoachStints, renderTecnicosPage, clearTecnicosPageFilters: window.clearTecnicosPageFilters };
    `);
    dom.window.__photoPromise = cucaPhotoPromise;

    // Verifica arredondamento de meses (>= 15 dias sobe, < 15 dias desce) e formato XaYm
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-01-01', '2021-01-15').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-01-01', '2021-01-15').tempoAnosLabel },
        { m: 0, a: '0a0m' }
    );
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-01-01', '2021-01-16').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-01-01', '2021-01-16').tempoAnosLabel },
        { m: 1, a: '0a1m' }
    );
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-03-01', '2022-06-10').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-03-01', '2022-06-10').tempoAnosLabel },
        { m: 15, a: '1a3m' }
    );
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-03-01', '2022-06-16').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-03-01', '2022-06-16').tempoAnosLabel },
        { m: 16, a: '1a4m' }
    );
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-03-20', '2021-05-05').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-03-20', '2021-05-05').tempoAnosLabel },
        { m: 2, a: '0a2m' }
    );
    assert.deepEqual(
        { m: dom.window.__api.calculateCoachTenure('2021-03-20', '2021-05-04').tempoMeses, a: dom.window.__api.calculateCoachTenure('2021-03-20', '2021-05-04').tempoAnosLabel },
        { m: 1, a: '0a1m' }
    );

    const stints = dom.window.__api.buildAtleticoCoachStints(allJogos);
    // Interinos (Éder Aleixo 1 jogo, Lucas Gonçalves 3 jogos e 2 jogos) devem ser ignorados!
    assert.equal(stints.length, 3, 'Deve gerar exatamente 3 passagens: Cuca (1ª), Levir Culpi e Cuca (2ª)');
    assert.deepEqual(Array.from(stints.map(s => `${s.nome}#${s.passagemNum}`)), ['Cuca#1', 'Levir Culpi#1', 'Cuca#2']);
    assert.equal(stints[0].games.length, 8, '1ª passagem do Cuca une jogos antes/depois da suspensão de 1 jogo');
    assert.equal(stints[0].temporadaInicial, 2012);
    assert.equal(stints[0].temporadaFinal, 2013);
    assert.equal(stints[0].tempoMeses, 12);
    assert.equal(stints[0].tempoAnosLabel, '1a0m');
    assert.equal(stints[2].temporadaInicial, 2021);
    assert.equal(stints[2].temporadaFinal, 2021);
    assert.equal(stints[2].tempoMeses, 6);
    assert.equal(stints[2].tempoAnosLabel, '0a6m');

    // Renderiza a página completa
    dom.window.__api.renderTecnicosPage();
    const doc = dom.window.document;
    // Verifica os 4 cards KPI (3 passagens: 12 meses, 6 meses, 3 meses -> média 7.0 meses, 1 com >= 1 ano, maior = 1a0m)
    assert.equal(doc.getElementById('tec-kpi-total').textContent.trim(), '3');
    assert.equal(doc.getElementById('tec-kpi-tempo-medio').textContent.trim(), '7.0 meses');
    assert.equal(doc.getElementById('tec-kpi-um-ano-mais').textContent.trim(), '1');
    assert.equal(doc.getElementById('tec-kpi-maior-duracao').textContent.trim(), '1a0m');
    assert.match(doc.getElementById('tec-kpi-maior-duracao-sub').textContent.trim(), /12 meses • Cuca \(1ª pass\.\)/);

    let rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 3);
    // 1º lugar (8 jogos): Cuca 1ª passagem
    assert.equal(rows[0].cells[0].textContent.trim(), '1º');
    assert.match(rows[0].cells[2].textContent.trim(), /Cuca.*1ª passagem/);
    assert.equal(rows[0].cells[3].textContent.trim(), '12');
    assert.equal(rows[0].cells[4].textContent.trim(), '1a0m');
    assert.equal(rows[0].cells[5].textContent.trim(), '2012');
    assert.equal(rows[0].cells[6].textContent.trim(), '2013');
    assert.equal(rows[0].cells[7].textContent.trim(), '8');
    assert.equal(rows[0].cells[8].textContent.trim(), '8');
    assert.equal(rows[0].cells[9].textContent.trim(), '0');
    assert.equal(rows[0].cells[10].textContent.trim(), '12'); // 4*2 + 4*1
    assert.equal(rows[0].cells[11].textContent.trim(), '0');
    assert.equal(rows[0].cells[12].textContent.trim(), '+12');
    assert.equal(rows[0].cells[13].textContent.trim(), '100.00%');
    assert.equal(rows[0].cells[14].textContent.trim(), '8'); // CS
    assert.equal(rows[0].cells[15].textContent.trim(), '0'); // CG
    assert.equal(rows[0].cells[16].textContent.trim(), '1.50');
    assert.equal(rows[0].cells[17].textContent.trim(), '0.00');

    // Verifica atualização lazy da foto do Cuca em AMBAS as passagens
    resolveCucaPhoto('data:image/png;base64,CUCAPHOTO');
    await cucaPhotoPromise;
    await new Promise(r => setTimeout(r, 0));
    assert.equal(rows[0].querySelector('img').src, 'data:image/png;base64,CUCAPHOTO');
    assert.equal(rows[1].querySelector('img').src, 'data:image/png;base64,CUCAPHOTO');

    // Filtro por período em Meses (mín 5, máx 8 -> deve retornar apenas Cuca 2ª passagem com 6.0 meses)
    doc.getElementById('tec-filter-periodo-unidade').value = 'meses';
    doc.getElementById('tec-filter-periodo-min').value = '5';
    doc.getElementById('tec-filter-periodo-max').value = '8';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 1);
    assert.match(rows[0].cells[2].textContent.trim(), /Cuca.*2ª passagem/);

    // Filtro por período em Anos (mín 1 -> deve retornar apenas Cuca 1ª passagem com 1.00 ano)
    doc.getElementById('tec-filter-periodo-unidade').value = 'anos';
    doc.getElementById('tec-filter-periodo-min').value = '1';
    doc.getElementById('tec-filter-periodo-max').value = '';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 1);
    assert.match(rows[0].cells[2].textContent.trim(), /Cuca.*1ª passagem/);

    // Limpar filtros e testar filtro de Campeonato = 'Libertadores'
    dom.window.__api.clearTecnicosPageFilters();
    assert.equal(doc.getElementById('tec-filter-periodo-unidade').value, 'meses');
    doc.getElementById('tec-filter-campeonato').value = 'Libertadores';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cells[7].textContent.trim(), '4'); // 4 jogos na Libertadores na 1ª passagem

    // Testar filtro de intervalo de Temporadas (2013 a 2014 -> Cuca 1ª passagem com 1 jogo em 2013 + Levir Culpi em 2014)
    dom.window.__api.clearTecnicosPageFilters();
    doc.getElementById('tec-filter-temporada-min').value = '2013';
    doc.getElementById('tec-filter-temporada-max').value = '2014';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].cells[2].textContent.trim(), 'Levir Culpi');
    assert.equal(rows[0].cells[7].textContent.trim(), '4');
    assert.equal(rows[0].cells[15].textContent.trim(), '4'); // 4 jogos sem marcar gol (CG)
    assert.match(rows[1].cells[2].textContent.trim(), /Cuca.*1ª passagem/);
    assert.equal(rows[1].cells[7].textContent.trim(), '1'); // apenas 1 jogo em 2013

    // Apenas temporada mínima = 2021 -> apenas Cuca 2ª passagem
    doc.getElementById('tec-filter-temporada-min').value = '2021';
    doc.getElementById('tec-filter-temporada-max').value = '';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 1);
    assert.match(rows[0].cells[2].textContent.trim(), /Cuca.*2ª passagem/);

    // Apenas temporada máxima = 2012 -> apenas Cuca 1ª passagem (7 jogos em 2012)
    doc.getElementById('tec-filter-temporada-min').value = '';
    doc.getElementById('tec-filter-temporada-max').value = '2012';
    dom.window.__api.renderTecnicosPage();
    rows = doc.querySelectorAll('#table-body-tecnicos-atletico tr');
    assert.equal(rows.length, 1);
    assert.match(rows[0].cells[2].textContent.trim(), /Cuca.*1ª passagem/);
    assert.equal(rows[0].cells[7].textContent.trim(), '7');

    // Verifica autopreenchimento inline ao digitar nos campos de Temporada, Campeonato e Técnico
    const campInput = doc.getElementById('tec-filter-campeonato');
    campInput.value = 'Lib';
    campInput.setSelectionRange(3, 3);
    campInput.dispatchEvent(new dom.window.InputEvent('input', { inputType: 'insertText', data: 'b' }));
    assert.equal(campInput.value, 'Libertadores');
    assert.equal(campInput.selectionStart, 3);
    assert.equal(campInput.selectionEnd, 'Libertadores'.length);

    const tempMinInput = doc.getElementById('tec-filter-temporada-min');
    tempMinInput.value = '202';
    tempMinInput.setSelectionRange(3, 3);
    tempMinInput.dispatchEvent(new dom.window.InputEvent('input', { inputType: 'insertText', data: '2' }));
    assert.equal(tempMinInput.value, '2021');
    assert.equal(tempMinInput.selectionStart, 3);
    assert.equal(tempMinInput.selectionEnd, 4);

    // Ao apagar (Backspace), não deve forçar autopreenchimento
    tempMinInput.value = '202';
    tempMinInput.setSelectionRange(3, 3);
    tempMinInput.dispatchEvent(new dom.window.InputEvent('input', { inputType: 'deleteContentBackward' }));
    assert.equal(tempMinInput.value, '202');

    // Limpar filtros zera temporada mínima, máxima e campeonato
    dom.window.__api.clearTecnicosPageFilters();
    assert.equal(doc.getElementById('tec-filter-temporada-min').value, '');
    assert.equal(doc.getElementById('tec-filter-temporada-max').value, '');
    assert.equal(doc.getElementById('tec-filter-campeonato').value, '');

    // Verifica que "Turco Mohamed" nos jogos encontra a foto cadastrada como "Antônio Mohamed" (Técnico 2022)
    dom.window.__api.state.jogadores.push({
        id: 777,
        id_jogador: 777,
        nome_completo: 'Antonio Ricardo Mohamed Matijevich',
        nome_guerra: 'Antônio Mohamed',
        posicao: 'Técnico',
        temporada: '2022',
        foto: 'data:image/png;base64,MOHAMEDPHOTO'
    });
    const turcoCandidates = dom.window.__api.findCoachPhotoCandidates('Turco Mohamed', 2022, 2022);
    assert.equal(turcoCandidates.length, 1);
    assert.equal(turcoCandidates[0].id, 777);

    dom.window.close();
});
