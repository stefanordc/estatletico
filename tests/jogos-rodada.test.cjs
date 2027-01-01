const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const between = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));

const setup = () => {
  const dom = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
  const games = ['11ª rodada', 'Semifinal', '2ª rodada', 'Final', '1ª rodada', ''].map((rodada, i) => ({
    id: i + 1, temporada: '2026', data: '2026-01-01', campeonato: 'Liga', rodada,
    casa: 'Atlético', fora: 'Rival', golsCasa: 1, golsFora: 0
  }));
  dom.window.state = { jogos: games, currentPage: 1, rowsPerPage: 20, sortConfig: {} };
  dom.window.eval(`
    const state = window.state;
    const setupAutocomplete = () => {};
    const scheduleInputRender = () => {};
    const formatPublico = String, formatRenda = String, formatCurrency = String;
    const parseCurrency = Number;
    const isAdmin = () => false;
    ${between('function sortInternal(', 'function sortTable(')}
    ${between('const renderJogos = ', 'window.showJogoDetail = ')}
    window.__renderJogos = renderJogos;
  `);
  const doc = dom.window.document;
  const column = () => {
    dom.window.__renderJogos();
    return [...doc.querySelectorAll('#table-body-jogos tr')].map(tr => tr.children[2].textContent);
  };
  return { dom, doc, column };
};

test('tabela de jogos tem a coluna Rodada/Fase alinhada com o cabeçalho', () => {
  const { dom, doc, column } = setup();
  assert.match(doc.querySelectorAll('#jogos-table th')[2].textContent, /Rodada\/Fase/);
  assert.deepEqual(column(), ['11ª rodada', 'Semifinal', '2ª rodada', 'Final', '1ª rodada', '-']);
  assert.equal(doc.querySelector('#table-body-jogos tr').children.length, doc.querySelectorAll('#jogos-table th').length);
  dom.window.close();
});

test('filtro de rodada/fase prioriza o valor exato e aceita busca parcial', () => {
  const { dom, doc, column } = setup();
  const filter = doc.getElementById('filter-rodada');
  filter.value = '1ª rodada';
  assert.deepEqual(column(), ['1ª rodada']);
  filter.value = 'final';
  assert.deepEqual(column(), ['Final']);
  filter.value = 'semi';
  assert.deepEqual(column(), ['Semifinal']);
  dom.window.close();
});

test('ordenação por rodada/fase segue a ordem natural', () => {
  const { dom, column } = setup();
  dom.window.state.sortConfig = { tableId: 'jogos-table', column: 'rodada', direction: 'asc' };
  assert.deepEqual(column(), ['-', '1ª rodada', '2ª rodada', '11ª rodada', 'Final', 'Semifinal']);
  dom.window.close();
});
