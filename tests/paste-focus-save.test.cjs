'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const source = app.slice(app.indexOf('const focusSaveButtonAfterPaste = '), app.indexOf('const normalizeStr = '));
const FOTO = 'data:image/jpeg;base64,QUJD';
const FIELDS = '<div id="area">Ctrl+V</div><input type="hidden" id="foto"><textarea id="obs"></textarea>';

const paste = async (html, { type = 'image/png', during } = {}) => {
    const { window: w } = new JSDOM(html, { runScripts: 'outside-only' });
    w.compressImage = async () => FOTO;
    w.eval(`${source}\nsetupPasteHandler('area', 'foto');`);
    const area = w.document.getElementById('area');
    area.focus();
    const event = new w.Event('paste');
    event.clipboardData = { items: [{ type, getAsFile: () => new w.Blob(['x'], { type }) }] };
    area.dispatchEvent(event);
    during?.(w.document);
    await new Promise(resolve => setTimeout(resolve, 60));
    return w.document;
};

test('colar a foto leva o foco ao botão de salvar do formulário', async () => {
    const d = await paste(`<form>${FIELDS}<button type="button">Outro</button><button type="submit" id="salvar">Cadastrar</button></form>`);
    assert.equal(d.getElementById('foto').value, FOTO);
    assert.equal(d.activeElement.id, 'salvar');
});

test('colar a foto no cadastro rápido leva o foco ao botão Salvar e Continuar', async () => {
    const d = await paste(`<div id="quick-add-modal"><button>X</button>${FIELDS}<div class="flex-end"><button type="button" class="btn-primary" id="salvar">Salvar e Continuar</button></div></div>`);
    assert.equal(d.activeElement.id, 'salvar');
});

test('não rouba o foco se o usuário já foi para outro campo, nem ao colar texto', async () => {
    const form = `<form>${FIELDS}<button type="submit" id="salvar">Cadastrar</button></form>`;
    const moved = await paste(form, { during: d => d.getElementById('obs').focus() });
    assert.equal(moved.getElementById('foto').value, FOTO);
    assert.equal(moved.activeElement.id, 'obs');
    const text = await paste(form, { type: 'text/plain' });
    assert.equal(text.activeElement.id, 'area');
});
