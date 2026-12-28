/**
 * Parser e matching do CSV de importação de jogos do Estatlético.
 * Aceita TSV (colar do Excel/Sheets) e CSV com ; ou ,.
 *
 * Formato atual:
 * Data, Campeonato, Adversário, Mando, Gols do mandante, Gols do visitante,
 * Estádio, Público, Renda, Árbitro, Jogador, Função, Titular, Gols, Técnico adversário
 *
 * Mando = Casa | Fora (posição do Atlético no jogo).
 *
 * Formato legado (ainda aceito):
 * Data, Mandante, Gols do mandante, Gols do visitante, Visitante, ...
 */

const GAME_CSV_HEADERS = [
    'Data',
    'Campeonato',
    'Adversário',
    'Mando',
    'Gols do mandante',
    'Gols do visitante',
    'Estádio',
    'Público',
    'Renda',
    'Árbitro',
    'Jogador',
    'Função',
    'Titular',
    'Gols',
    'Técnico adversário'
];

const MATCH_UNIQUE_FIELDS = [
    'data',
    'campeonato',
    'adversario',
    'mando',
    'mandante',
    'golsMandante',
    'golsVisitante',
    'visitante',
    'estadio',
    'publico',
    'renda',
    'arbitro',
    'tecnicoAdversario'
];

const normalizeImportText = (str) => {
    if (str === undefined || str === null) return '';
    return String(str)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .replace(/\s+/g, ' ');
};

const detectDelimiter = (headerLine) => {
    if (headerLine.includes('\t')) return '\t';
    if (headerLine.split(';').length >= headerLine.split(',').length) return ';';
    return ',';
};

const splitCsvLine = (line, delimiter) => {
    const cells = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }
        if (ch === delimiter && !inQuotes) {
            cells.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    cells.push(current.trim());
    return cells;
};

const normalizeHeaderName = (header) => normalizeImportText(header);

const HEADER_ALIASES = {
    data: 'data',
    campeonato: 'campeonato',
    rodada: 'rodada',
    adversario: 'adversario',
    mando: 'mando',
    mandante: 'mandante',
    'gols mandante': 'golsMandante',
    'gols do mandante': 'golsMandante',
    'gols visitante': 'golsVisitante',
    'gols do visitante': 'golsVisitante',
    visitante: 'visitante',
    estadio: 'estadio',
    publico: 'publico',
    renda: 'renda',
    arbitro: 'arbitro',
    jogador: 'jogador',
    funcao: 'funcao',
    titular: 'titular',
    gols: 'gols',
    'tecnico atletico': 'tecnicoAtletico',
    'tecnico do atletico': 'tecnicoAtletico',
    'tecnico adversario': 'tecnicoAdversario',
    'tecnico do adversario': 'tecnicoAdversario'
};

const isNotIdentifiedValue = (value) => {
    const norm = normalizeImportText(value);
    return norm === 'nao identificado' || norm === 'nao identificada' || norm === 'n/i' || norm === 'ni';
};

const parseBrazilianDateToIso = (value) => {
    const raw = String(value || '').trim();
    const br = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (br) {
        const day = br[1].padStart(2, '0');
        const month = br[2].padStart(2, '0');
        const year = br[3];
        return `${year}-${month}-${day}`;
    }
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return raw;
    return '';
};

const seasonFromIsoDate = (isoDate) => {
    const match = String(isoDate || '').match(/^(\d{4})-/);
    return match ? match[1] : '';
};

const parseIntegerCell = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    const digits = raw.replace(/[^\d-]/g, '');
    if (digits === '' || digits === '-') return null;
    const num = Number.parseInt(digits, 10);
    return Number.isNaN(num) ? null : num;
};

const parseRendaCell = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    let clean = raw.replace('R$', '').replace(/\s/g, '');
    if (clean.includes(',') && clean.includes('.')) {
        clean = clean.replace(/\./g, '').replace(',', '.');
    } else if (clean.includes(',')) {
        clean = clean.replace(',', '.');
    }
    const num = Number.parseFloat(clean);
    return Number.isNaN(num) ? null : num;
};

const parseTitularCell = (value) => {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === '1' || raw === 'true' || raw === 'sim' || raw === 's') return true;
    if (raw === '0' || raw === 'false' || raw === 'nao' || raw === 'não' || raw === 'n') return false;
    return null;
};

/** Normaliza Mando do CSV: 'casa' | 'fora' | null */
const parseMandoCell = (value) => {
    const norm = normalizeImportText(value);
    if (!norm) return null;
    if (norm === 'casa' || norm === 'home' || norm === 'mandante' || norm === 'c') return 'casa';
    if (norm === 'fora' || norm === 'away' || norm === 'visitante' || norm === 'f') return 'fora';
    return null;
};

const isCoachRole = (funcao) => {
    const norm = normalizeImportText(funcao);
    return norm === 'tecnico' || norm === 'treinador';
};

const normalizeClubLookup = (str) => normalizeImportText(str).replace(/[-\s]+/g, ' ');

const isAtleticoClub = (name) => {
    const norm = normalizeClubLookup(name);
    return norm === 'atletico' || norm === 'atletico mg' || norm === 'atletico mineiro';
};

/**
 * Expande célula de jogador com cadeia de substituições entre parênteses.
 *
 * "Titular (Sub1) (Sub2)" = titular saiu, Sub1 entrou e também saiu, Sub2 entrou.
 * "Gutierrez) (Marquinhos" = forma truncada da extração com os dois que entraram.
 */
const expandPlayerSubstitutionChain = (rawName, { titular = null, gols = 0, funcao = '', lineNumber } = {}) => {
    const text = String(rawName || '').trim();
    if (!text) return [];

    const makeEntry = (jogador, opts = {}) => ({
        jogador,
        funcao: String(funcao || '').trim(),
        titular: opts.titular ?? null,
        gols: opts.gols ?? 0,
        substituido: Boolean(opts.substituido),
        lineNumber,
        fromChain: Boolean(opts.fromChain)
    });

    const parenSubs = [...text.matchAll(/\(([^)]+)\)/g)]
        .map(match => String(match[1] || '').trim())
        .filter(Boolean);

    let base = '';
    let subs = [];

    if (parenSubs.length >= 2) {
        base = text.replace(/\([^)]*\)/g, '').replace(/[()]/g, '').trim();
        subs = parenSubs;
    } else {
        // Extração truncada: "Gutierrez) (Marquinhos" ou "Gutierrez) (Marquinhos)"
        const broken = text.match(/^([^()\n\t]+?)\)\s*\(([^)\n\t]+)\)?\s*$/);
        if (broken) {
            const first = broken[1].trim();
            const second = broken[2].trim();
            if (first && second) {
                subs = [first, second];
            }
        }
    }

    if (subs.length < 2) {
        return [makeEntry(text, { titular, gols, fromChain: false })];
    }

    const chain = [];
    if (base) {
        chain.push(makeEntry(base, {
            titular: titular === null ? true : titular,
            gols,
            substituido: true,
            fromChain: true
        }));
    }
    subs.forEach((subName, index) => {
        const isLast = index === subs.length - 1;
        chain.push(makeEntry(subName, {
            titular: false,
            gols: base || index > 0 ? 0 : gols,
            substituido: !isLast,
            fromChain: true
        }));
    });
    return chain;
};

const extractWideLineupColumns = (headerCells) => {
    const titulares = new Map();
    const reservas = new Map();

    const ensureSlot = (map, slot) => {
        if (!map.has(slot)) map.set(slot, { slot, name: undefined, saiu: undefined, substituto: undefined });
        return map.get(slot);
    };

    headerCells.forEach((header, index) => {
        let match = header.match(/^titular\s+(\d+)$/);
        if (match) { ensureSlot(titulares, Number(match[1])).name = index; return; }
        match = header.match(/^titular\s+(\d+)\s+saiu$/);
        if (match) { ensureSlot(titulares, Number(match[1])).saiu = index; return; }
        match = header.match(/^titular\s+(\d+)\s+substituto$/);
        if (match) { ensureSlot(titulares, Number(match[1])).substituto = index; return; }

        match = header.match(/^reserva\s+(\d+)$/);
        if (match) { ensureSlot(reservas, Number(match[1])).name = index; return; }
        match = header.match(/^reserva\s+(\d+)\s+saiu$/);
        if (match) { ensureSlot(reservas, Number(match[1])).saiu = index; return; }
        match = header.match(/^reserva\s+(\d+)\s+substituto$/);
        if (match) { ensureSlot(reservas, Number(match[1])).substituto = index; }
    });

    const sortSlots = (map) => [...map.values()].sort((a, b) => a.slot - b.slot);
    return {
        titulares: sortSlots(titulares),
        reservas: sortSlots(reservas)
    };
};

const buildWideLineupPlayers = (titulares, reservas, lineNumber) => {
    const players = [];
    const warnings = [];
    const reserveItems = (reservas || [])
        .filter(item => String(item?.name || '').trim() !== '')
        .map(item => ({
            ...item,
            name: String(item.name).trim(),
            norm: normalizeImportText(item.name),
            saiu: Boolean(item.saiu),
            substituto: String(item.substituto || '').trim(),
            used: false
        }));

    const findUnusedReserve = (rawName) => {
        const target = normalizeImportText(rawName);
        if (!target) return null;
        return reserveItems.find(item => !item.used && item.norm === target) || null;
    };

    (titulares || []).forEach(slotItem => {
        const name = String(slotItem?.name || '').trim();
        if (!name) return;

        const titularEntry = {
            jogador: name,
            funcao: 'Jogador',
            titular: true,
            gols: 0,
            substituido: Boolean(slotItem.saiu),
            lineNumber,
            fromChain: false
        };
        players.push(titularEntry);

        let current = {
            name,
            saiu: Boolean(slotItem.saiu),
            substituto: String(slotItem.substituto || '').trim()
        };
        const visited = new Set([normalizeImportText(name)]);

        while (current.saiu && current.substituto) {
            const subNorm = normalizeImportText(current.substituto);
            if (!subNorm || visited.has(subNorm)) break;
            visited.add(subNorm);

            const reserve = findUnusedReserve(current.substituto);
            if (reserve) {
                reserve.used = true;
                players.push({
                    jogador: reserve.name,
                    funcao: 'Jogador',
                    titular: false,
                    gols: 0,
                    substituido: reserve.saiu,
                    lineNumber,
                    fromChain: true
                });
                current = reserve;
                continue;
            }

            if (reserveItems.length === 0) {
                players.push({
                    jogador: current.substituto,
                    funcao: 'Jogador',
                    titular: false,
                    gols: 0,
                    substituido: false,
                    lineNumber,
                    fromChain: true
                });
            } else {
                warnings.push({
                    campo: 'Substituição',
                    valor: `${current.name} -> ${current.substituto} (não localizado nas colunas de reservas)`
                });
            }
            break;
        }
    });

    reserveItems.forEach(reserve => {
        if (reserve.used) return;
        players.push({
            jogador: reserve.name,
            funcao: 'Jogador',
            titular: false,
            gols: 0,
            substituido: reserve.saiu,
            lineNumber,
            fromChain: false
        });
    });

    return { players, warnings };
};

const parseWideGamesCsv = (lines, headerCells, columnIndex, delimiter) => {
    const lineupColumns = extractWideLineupColumns(headerCells);
    const hasAdversarioFormat = columnIndex.adversario !== undefined;
    const hasTeams = columnIndex.mandante !== undefined && columnIndex.visitante !== undefined;
    const missing = [];
    if (columnIndex.data === undefined) missing.push('Data');
    if (!hasTeams && !hasAdversarioFormat) missing.push('Mandante/Visitante');
    if (lineupColumns.titulares.length === 0) missing.push('Titular 1');

    if (missing.length) {
        return {
            ok: false,
            error: `Cabeçalho incompleto. Colunas obrigatórias ausentes: ${missing.join(', ')}.`,
            format: 'wide',
            games: [],
            delimiter
        };
    }

    const games = [];
    for (let i = 1; i < lines.length; i++) {
        const cells = splitCsvLine(lines[i], delimiter);
        const get = (key) => {
            const idx = columnIndex[key];
            return idx === undefined ? '' : (cells[idx] ?? '');
        };
        const getIdx = (idx) => (idx === undefined ? '' : (cells[idx] ?? ''));

        const dataRaw = get('data');
        const mandanteRaw = get('mandante');
        const visitanteRaw = get('visitante');
        const adversarioRaw = get('adversario');
        if (!dataRaw && !mandanteRaw && !visitanteRaw && !adversarioRaw) continue;

        const dataIso = parseBrazilianDateToIso(dataRaw);
        const arbitroRaw = get('arbitro');
        const publicoRaw = get('publico');
        const tecnicoAtleticoRaw = get('tecnicoAtletico');
        const tecnicoAdversarioRaw = get('tecnicoAdversario');

        const titulares = lineupColumns.titulares.map(col => ({
            slot: col.slot,
            name: getIdx(col.name),
            saiu: parseTitularCell(getIdx(col.saiu)) === true,
            substituto: getIdx(col.substituto)
        }));
        const reservas = lineupColumns.reservas.map(col => ({
            slot: col.slot,
            name: getIdx(col.name),
            saiu: parseTitularCell(getIdx(col.saiu)) === true,
            substituto: getIdx(col.substituto)
        }));

        const { players, warnings } = buildWideLineupPlayers(titulares, reservas, i + 1);
        const coaches = [];
        if (tecnicoAtleticoRaw || tecnicoAdversarioRaw) {
            coaches.push({
                tecnicoAtletico: String(tecnicoAtleticoRaw || '').trim(),
                tecnicoAdversario: String(tecnicoAdversarioRaw || '').trim(),
                lineNumber: i + 1
            });
        }

        const match = {
            data: dataRaw,
            dataIso,
            temporada: seasonFromIsoDate(dataIso),
            rodada: get('rodada'),
            campeonato: get('campeonato'),
            adversario: adversarioRaw,
            mando: get('mando'),
            mandoResolved: parseMandoCell(get('mando')),
            mandante: mandanteRaw,
            golsMandante: parseIntegerCell(get('golsMandante')) ?? 0,
            golsVisitante: parseIntegerCell(get('golsVisitante')) ?? 0,
            visitante: visitanteRaw,
            estadio: get('estadio'),
            publico: isNotIdentifiedValue(publicoRaw) ? null : parseIntegerCell(publicoRaw),
            publicoNaoIdentificado: isNotIdentifiedValue(publicoRaw),
            renda: parseRendaCell(get('renda')),
            arbitro: arbitroRaw,
            arbitroNaoIdentificado: isNotIdentifiedValue(arbitroRaw),
            tecnicoAtletico: tecnicoAtleticoRaw,
            tecnicoAdversario: tecnicoAdversarioRaw,
            format: hasTeams ? 'wide' : 'adversario',
            hasExplicitSubstitutions: true
        };

        games.push({
            ok: true,
            error: null,
            rows: [],
            match,
            players,
            coaches,
            warnings,
            lineNumber: i + 1,
            delimiter
        });
    }

    if (games.length === 0) {
        return {
            ok: false,
            error: 'Nenhum jogo válido foi encontrado nas linhas do CSV.',
            format: 'wide',
            games: [],
            delimiter
        };
    }

    return { ok: true, error: null, format: 'wide', games, delimiter };
};

const parseGamesCsv = (text) => {
    const source = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!source) {
        return { ok: false, error: 'Cole o CSV do(s) jogo(s) antes de continuar.', format: null, games: [] };
    }

    const lines = source.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== '');
    if (lines.length < 2) {
        return { ok: false, error: 'O CSV precisa ter o cabeçalho e pelo menos uma linha de dados.', format: null, games: [] };
    }

    const delimiter = detectDelimiter(lines[0]);
    const headerCells = splitCsvLine(lines[0], delimiter).map(normalizeHeaderName);
    const columnIndex = {};
    headerCells.forEach((header, index) => {
        const key = HEADER_ALIASES[header];
        if (key && columnIndex[key] === undefined) columnIndex[key] = index;
    });

    const isWideFormat = headerCells.some(header => /^titular\s+\d+$/.test(header));
    if (isWideFormat) {
        return parseWideGamesCsv(lines, headerCells, columnIndex, delimiter);
    }

    const single = parseSingleRowPerPlayerCsv(lines, columnIndex, delimiter);
    if (!single.ok) {
        return { ok: false, error: single.error, format: null, games: [] };
    }
    return {
        ok: true,
        error: null,
        format: single.match?.format || 'legacy',
        games: [single],
        delimiter
    };
};

const parseSingleRowPerPlayerCsv = (lines, columnIndex, delimiter) => {
    const hasAdversarioFormat = columnIndex.adversario !== undefined;
    const hasLegacyTeams = columnIndex.mandante !== undefined && columnIndex.visitante !== undefined;
    const required = ['data', 'jogador', 'funcao'];
    const missing = required.filter(key => columnIndex[key] === undefined);
    if (!hasAdversarioFormat && !hasLegacyTeams) {
        missing.push('Adversário (ou Mandante/Visitante)');
    }
    if (missing.length) {
        return {
            ok: false,
            error: `Cabeçalho incompleto. Colunas obrigatórias ausentes: ${missing.join(', ')}.`,
            rows: [],
            match: null,
            players: [],
            coaches: []
        };
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
        const cells = splitCsvLine(lines[i], delimiter);
        const get = (key) => {
            const idx = columnIndex[key];
            return idx === undefined ? '' : (cells[idx] ?? '');
        };
        rows.push({
            data: get('data'),
            campeonato: get('campeonato'),
            rodada: get('rodada'),
            adversario: get('adversario'),
            mando: get('mando'),
            mandante: get('mandante'),
            golsMandante: get('golsMandante'),
            golsVisitante: get('golsVisitante'),
            visitante: get('visitante'),
            estadio: get('estadio'),
            publico: get('publico'),
            renda: get('renda'),
            arbitro: get('arbitro'),
            jogador: get('jogador'),
            funcao: get('funcao'),
            titular: get('titular'),
            gols: get('gols'),
            tecnicoAdversario: get('tecnicoAdversario'),
            lineNumber: i + 1
        });
    }

    const first = rows[0];
    const dataIso = parseBrazilianDateToIso(first.data);
    const match = {
        data: first.data,
        dataIso,
        temporada: seasonFromIsoDate(dataIso),
        rodada: first.rodada,
        campeonato: first.campeonato,
        adversario: first.adversario,
        mando: first.mando,
        mandoResolved: parseMandoCell(first.mando),
        mandante: first.mandante,
        golsMandante: parseIntegerCell(first.golsMandante) ?? 0,
        golsVisitante: parseIntegerCell(first.golsVisitante) ?? 0,
        visitante: first.visitante,
        estadio: first.estadio,
        publico: isNotIdentifiedValue(first.publico) ? null : parseIntegerCell(first.publico),
        publicoNaoIdentificado: isNotIdentifiedValue(first.publico),
        renda: parseRendaCell(first.renda),
        arbitro: first.arbitro,
        arbitroNaoIdentificado: isNotIdentifiedValue(first.arbitro),
        tecnicoAdversario: first.tecnicoAdversario,
        format: hasAdversarioFormat ? 'adversario' : 'legacy',
        hasExplicitSubstitutions: false
    };

    const players = [];
    const coaches = [];
    rows.forEach(row => {
        if (isCoachRole(row.funcao)) {
            coaches.push({
                tecnicoAtletico: String(row.jogador || '').trim(),
                tecnicoAdversario: String(row.tecnicoAdversario || match.tecnicoAdversario || '').trim(),
                lineNumber: row.lineNumber
            });
            return;
        }
        const name = String(row.jogador || '').trim();
        if (!name) return;
        const expanded = expandPlayerSubstitutionChain(name, {
            titular: parseTitularCell(row.titular),
            gols: parseIntegerCell(row.gols) ?? 0,
            funcao: row.funcao,
            lineNumber: row.lineNumber
        });
        players.push(...expanded);
    });

    return { ok: true, error: null, rows, match, players, coaches, warnings: [], delimiter };
};

const parseGameCsv = (text) => {
    const batch = parseGamesCsv(text);
    if (!batch.ok || !batch.games.length) {
        return {
            ok: false,
            error: batch.error || 'Cole o CSV do jogo antes de continuar.',
            rows: [],
            match: null,
            players: [],
            coaches: []
        };
    }
    return batch.games[0];
};

const findUniqueByNormalizedName = (list, field, rawName, { clubStyle = false } = {}) => {
    const normalize = clubStyle ? normalizeClubLookup : normalizeImportText;
    const target = normalize(rawName);
    if (!target) return null;
    const matches = (list || []).filter(item => normalize(item?.[field]) === target);
    return matches.length === 1 ? matches[0] : null;
};

const findUniquePlayerForSeason = (jogadores, name, season) => {
    const target = normalizeImportText(name);
    const seasonStr = String(season || '').trim();
    if (!target || !seasonStr) return null;
    const matches = (jogadores || []).filter(p =>
        String(p.temporada || '').trim() === seasonStr
        && p.posicao !== 'Técnico'
        && normalizeImportText(p.nome_guerra) === target
    );
    return matches.length === 1 ? matches[0] : null;
};

const findRegisteredCoachName = (knownNames, rawName) => {
    const target = normalizeImportText(rawName);
    if (!target) return null;
    const matches = [...new Set((knownNames || []).filter(Boolean))]
        .filter(name => normalizeImportText(name) === target);
    return matches.length === 1 ? matches[0] : null;
};

const applyCsvAlias = (aliases, category, rawValue) => {
    const value = String(rawValue || '').trim();
    if (!value) return '';
    const mapped = aliases?.[category]?.[normalizeImportText(value)];
    return mapped ? String(mapped).trim() : value;
};

const resolveGameCsvAgainstCatalogs = (parsed, catalogs = {}) => {
    const aliases = catalogs.aliases || {};
    const missing = [];
    const resolved = {
        match: { ...parsed.match },
        filled: {},
        players: [],
        skippedPlayers: [],
        tecnicoAtletico: null,
        tecnicoAdversario: null
    };

    const tryFill = (label, rawValue, finder, aliasCategory = null) => {
        const value = String(rawValue || '').trim();
        if (!value) return;
        const lookupValue = aliasCategory ? applyCsvAlias(aliases, aliasCategory, value) : value;
        const found = finder(lookupValue, value);
        if (found) {
            resolved.filled[label] = found;
        } else {
            missing.push({ campo: label, valor: value });
        }
    };

    tryFill('Campeonato', parsed.match.campeonato, (value) => {
        const candidates = [value];
        const stripped = String(value || '').replace(/^campeonato\s+/i, '').trim();
        if (stripped && normalizeImportText(stripped) !== normalizeImportText(value)) {
            candidates.push(stripped);
        }
        if (stripped) candidates.push(`Campeonato ${stripped}`);

        let competition = null;
        for (const candidate of candidates) {
            competition = findUniqueByNormalizedName(catalogs.competicoes, 'campeonato', candidate);
            if (competition) break;
        }
        if (!competition) return null;
        resolved.match.campeonatoResolved = competition.campeonato;
        return competition.campeonato;
    }, 'competicoes');

    let stadium = null;
    tryFill('Estádio', parsed.match.estadio, (value) => {
        stadium = findUniqueByNormalizedName(catalogs.estadios, 'nome', value);
        if (!stadium) return null;
        resolved.match.estadioResolved = stadium.nome;
        resolved.match.estadioId = stadium.id;
        resolved.match.estadioEstado = stadium.estado || '';
        resolved.match.estadioPais = stadium.pais || '';
        resolved.match.estadioMandante = stadium.mandante || '';
        return stadium.nome;
    }, 'estadios');

    const atleticoClub = findUniqueByNormalizedName(catalogs.adversarios, 'clube', 'Atlético', { clubStyle: true });
    const atleticoName = atleticoClub?.clube || 'Atlético';

    if (parsed.match.format === 'adversario' || (!parsed.match.mandante && parsed.match.adversario)) {
        // Formato novo: Adversário + Mando (Casa/Fora do Atlético).
        // Sem Mando, cai no fallback pelo mandante do estádio.
        let opponentClub = null;
        tryFill('Adversário', parsed.match.adversario, (value) => {
            if (isAtleticoClub(value)) return null;
            opponentClub = findUniqueByNormalizedName(catalogs.adversarios, 'clube', value, { clubStyle: true });
            if (!opponentClub) return null;
            resolved.match.adversarioResolved = opponentClub.clube;
            return opponentClub.clube;
        }, 'adversarios');

        const opponentName = opponentClub?.clube || '';
        const mando = parsed.match.mandoResolved || parseMandoCell(parsed.match.mando);
        resolved.match.mandoResolved = mando;

        let atleticoIsHome;
        let orientationSource = 'stadium';
        if (mando === 'casa') {
            atleticoIsHome = true;
            orientationSource = 'mando';
            resolved.filled.Mando = 'Casa';
        } else if (mando === 'fora') {
            atleticoIsHome = false;
            orientationSource = 'mando';
            resolved.filled.Mando = 'Fora';
        } else {
            if (String(parsed.match.mando || '').trim()) {
                missing.push({ campo: 'Mando', valor: parsed.match.mando });
            }
            const stadiumHome = String(stadium?.mandante || '').trim();
            atleticoIsHome = isAtleticoClub(stadiumHome) || (!stadiumHome && !opponentName);
            orientationSource = 'stadium';
        }

        if (atleticoIsHome) {
            resolved.match.mandanteResolved = atleticoName;
            resolved.match.mandanteId = atleticoClub?.id;
            if (opponentName) {
                resolved.match.visitanteResolved = opponentName;
                resolved.match.visitanteId = opponentClub.id;
            }
        } else {
            if (opponentName) {
                resolved.match.mandanteResolved = opponentName;
                resolved.match.mandanteId = opponentClub.id;
            }
            resolved.match.visitanteResolved = atleticoName;
            resolved.match.visitanteId = atleticoClub?.id;
        }
        resolved.match.mandanteFromStadium = orientationSource === 'stadium';
        resolved.match.orientationSource = orientationSource;
        if (opponentName) resolved.filled['Adversário'] = opponentName;
    } else {
        // Formato legado / largo: Mandante + Visitante do CSV.
        let homeClub = null;
        let awayClub = null;
        tryFill('Mandante', parsed.match.mandante, (value) => {
            if (isAtleticoClub(value)) {
                homeClub = atleticoClub || { clube: atleticoName, id: atleticoClub?.id };
                resolved.match.mandanteResolved = atleticoName;
                resolved.match.mandanteId = atleticoClub?.id;
                return atleticoName;
            }
            homeClub = findUniqueByNormalizedName(catalogs.adversarios, 'clube', value, { clubStyle: true });
            if (!homeClub) return null;
            resolved.match.mandanteResolved = homeClub.clube;
            resolved.match.mandanteId = homeClub.id;
            return homeClub.clube;
        }, 'adversarios');

        tryFill('Visitante', parsed.match.visitante, (value) => {
            if (isAtleticoClub(value)) {
                awayClub = atleticoClub || { clube: atleticoName, id: atleticoClub?.id };
                resolved.match.visitanteResolved = atleticoName;
                resolved.match.visitanteId = atleticoClub?.id;
                return atleticoName;
            }
            awayClub = findUniqueByNormalizedName(catalogs.adversarios, 'clube', value, { clubStyle: true });
            if (!awayClub) return null;
            resolved.match.visitanteResolved = awayClub.clube;
            resolved.match.visitanteId = awayClub.id;
            return awayClub.clube;
        }, 'adversarios');

        const opponentFromCsv = isAtleticoClub(parsed.match.mandante)
            ? (awayClub?.clube || resolved.match.visitanteResolved || '')
            : (homeClub?.clube || resolved.match.mandanteResolved || '');
        if (opponentFromCsv && !isAtleticoClub(opponentFromCsv)) {
            resolved.match.adversarioResolved = opponentFromCsv;
            resolved.filled['Adversário'] = opponentFromCsv;
        }
        resolved.match.mandanteFromStadium = false;
    }

    if (parsed.match.arbitroNaoIdentificado || isNotIdentifiedValue(parsed.match.arbitro)) {
        resolved.match.arbitroNaoIdentificado = true;
        resolved.filled['Árbitro'] = 'Não identificado';
    } else {
        tryFill('Árbitro', parsed.match.arbitro, (value) => {
            const referee = findUniqueByNormalizedName(catalogs.arbitros, 'nome', value);
            if (!referee) return null;
            resolved.match.arbitroResolved = referee.nome;
            resolved.match.arbitroId = referee.id;
            resolved.match.arbitroFederacao = referee.federacao || '';
            return referee.nome;
        }, 'arbitros');
    }

    if (parsed.match.publicoNaoIdentificado) {
        resolved.match.publicoNaoIdentificado = true;
        resolved.filled['Público'] = 'Não identificado';
    }

    const coachRow = parsed.coaches[0] || null;
    const tecnicoAdvRaw = coachRow?.tecnicoAdversario || parsed.match.tecnicoAdversario;
    tryFill('Técnico adversário', tecnicoAdvRaw, (value) => {
        const name = findRegisteredCoachName(catalogs.tecnicosAdversarios, value);
        if (!name) return null;
        resolved.tecnicoAdversario = name;
        return name;
    }, 'tecnicosAdversarios');

    const tecnicoAtleRaw = coachRow?.tecnicoAtletico || parsed.match.tecnicoAtletico || '';
    if (tecnicoAtleRaw) {
        tryFill('Técnico do Atlético', tecnicoAtleRaw, (value) => {
            const byGames = findRegisteredCoachName(catalogs.tecnicosAtletico, value);
            if (byGames) {
                resolved.tecnicoAtletico = byGames;
                return byGames;
            }
            const target = normalizeImportText(value);
            const seasonStr = String(parsed.match.temporada || '').trim();
            const coachesInRoster = (catalogs.jogadores || []).filter(p =>
                p.posicao === 'Técnico' && normalizeImportText(p.nome_guerra) === target
            );
            const sameSeason = seasonStr
                ? coachesInRoster.filter(p => String(p.temporada || '').trim() === seasonStr)
                : [];
            if (sameSeason.length === 1) {
                resolved.tecnicoAtletico = sameSeason[0].nome_guerra;
                return sameSeason[0].nome_guerra;
            }
            const uniqueNames = [...new Set(coachesInRoster.map(p => p.nome_guerra).filter(Boolean))];
            if (uniqueNames.length === 1) {
                resolved.tecnicoAtletico = uniqueNames[0];
                return uniqueNames[0];
            }
            return null;
        }, 'tecnicosAtletico');
    }

    (parsed.warnings || []).forEach(warning => {
        if (warning?.campo && warning?.valor) {
            missing.push({ campo: warning.campo, valor: warning.valor });
        }
    });

    parsed.players.forEach(playerRow => {
        const aliasedName = applyCsvAlias(aliases, 'jogadores', playerRow.jogador);
        const player = findUniquePlayerForSeason(
            catalogs.jogadores,
            aliasedName,
            parsed.match.temporada
        );
        if (!player) {
            resolved.skippedPlayers.push(playerRow);
            missing.push({ campo: 'Jogador', valor: playerRow.jogador });
            return;
        }
        resolved.players.push({
            ...playerRow,
            player,
            jogador: player.nome_guerra,
            posicao: player.posicao,
            id: player.id,
            idJogador: player.id_jogador || null,
            titular: playerRow.titular === null ? true : playerRow.titular,
            substituido: Boolean(playerRow.substituido),
            golsCount: playerRow.gols || 0
        });
    });

    const seenMissing = new Set();
    resolved.missing = missing.filter(item => {
        const key = `${normalizeImportText(item.campo)}|${normalizeImportText(item.valor)}`;
        if (seenMissing.has(key)) return false;
        seenMissing.add(key);
        return true;
    });

    return resolved;
};

const normalizeCompetitionForCompare = (name) => {
    const cleaned = normalizeImportText(name)
        .replace(/^campeonato\s+/i, '')
        .trim();
    if (/^amistoso\b/i.test(cleaned)) return 'amistoso';
    return cleaned;
};

const getExistingGameOpponentName = (jogo) => {
    const casa = String(jogo?.casa || '').trim();
    const fora = String(jogo?.fora || '').trim();
    if (casa && !isAtleticoClub(casa)) return casa;
    if (fora && !isAtleticoClub(fora)) return fora;
    return '';
};

const doLineupsMatch = (parsedGame, existingLineup, catalogs = {}) => {
    const aliases = catalogs.aliases || {};
    const season = parsedGame?.match?.temporada || '';
    const csvRawPlayers = (parsedGame?.players || []).filter(p => String(p?.jogador || '').trim() !== '');
    const existingRawPlayers = (existingLineup || []).filter(p =>
        String(p?.jogador || '').trim() !== '' || (p?.idJogador !== undefined && p?.idJogador !== null && p?.idJogador !== '')
    );

    if (csvRawPlayers.length === 0 || csvRawPlayers.length !== existingRawPlayers.length) {
        return false;
    }

    const csvEntries = csvRawPlayers.map(playerRow => {
        const aliasedName = applyCsvAlias(aliases, 'jogadores', playerRow.jogador);
        const resolvedPlayer = findUniquePlayerForSeason(catalogs.jogadores, aliasedName, season);
        return {
            id: resolvedPlayer?.id_jogador != null && resolvedPlayer.id_jogador !== '' ? String(resolvedPlayer.id_jogador) : null,
            name: normalizeImportText(resolvedPlayer?.nome_guerra || aliasedName),
            rawName: normalizeImportText(playerRow.jogador)
        };
    });

    const rosterByGlobalId = new Map();
    (catalogs.jogadores || []).forEach(p => {
        if (p?.id_jogador != null && p.id_jogador !== '' && p.nome_guerra) {
            const key = String(p.id_jogador);
            if (!rosterByGlobalId.has(key)) rosterByGlobalId.set(key, normalizeImportText(p.nome_guerra));
        }
    });

    const existingEntries = existingRawPlayers.map(entry => {
        const id = entry?.idJogador != null && entry.idJogador !== '' ? String(entry.idJogador) : null;
        return {
            id,
            name: normalizeImportText(entry?.jogador),
            rosterName: id ? (rosterByGlobalId.get(id) || '') : '',
            used: false
        };
    });

    // Primeiro casa por idJogador (mais preciso para homônimos), depois por nome normalizado.
    const unmatchedCsv = [];
    for (const csvEntry of csvEntries) {
        if (csvEntry.id) {
            const byId = existingEntries.find(ex => !ex.used && ex.id && ex.id === csvEntry.id);
            if (byId) {
                byId.used = true;
                continue;
            }
        }
        unmatchedCsv.push(csvEntry);
    }

    for (const csvEntry of unmatchedCsv) {
        const byName = existingEntries.find(ex => !ex.used && (
            (csvEntry.name && (ex.name === csvEntry.name || ex.rosterName === csvEntry.name))
            || (csvEntry.rawName && ex.name === csvEntry.rawName)
        ));
        if (!byName) return false;
        byName.used = true;
    }

    return true;
};

const findMatchingExistingGame = (parsedGame, existingJogos = [], catalogs = {}) => {
    if (!parsedGame?.match || !existingJogos?.length) return null;

    const csvDate = parsedGame.match.dataIso || parseBrazilianDateToIso(parsedGame.match.data);
    if (!csvDate) return null;

    const aliases = catalogs.aliases || {};
    const resolved = resolveGameCsvAgainstCatalogs(parsedGame, catalogs);

    const csvCompRaw = resolved.match.campeonatoResolved
        || applyCsvAlias(aliases, 'competicoes', parsedGame.match.campeonato);
    const csvComp = normalizeCompetitionForCompare(csvCompRaw);

    const rawOpponent = parsedGame.match.adversario
        || (isAtleticoClub(parsedGame.match.mandante) ? parsedGame.match.visitante : parsedGame.match.mandante);
    const csvOpponentRaw = resolved.match.adversarioResolved
        || applyCsvAlias(aliases, 'adversarios', rawOpponent);
    const csvOpponentNorm = normalizeClubLookup(csvOpponentRaw);
    const csvOpponentId = isAtleticoClub(resolved.match.mandanteResolved || parsedGame.match.mandante)
        ? resolved.match.visitanteId
        : resolved.match.mandanteId;

    if (!csvComp || (!csvOpponentNorm && csvOpponentId == null)) return null;

    for (const existing of existingJogos) {
        const existingDate = parseBrazilianDateToIso(existing?.data) || String(existing?.data || '').trim();
        if (existingDate !== csvDate) continue;

        const existingComp = normalizeCompetitionForCompare(existing?.campeonato);
        if (existingComp !== csvComp) continue;

        const existingOpponentNorm = normalizeClubLookup(getExistingGameOpponentName(existing));
        const opponentMatches = (
            csvOpponentId != null
            && existing?.adversarioId != null
            && String(existing.adversarioId) === String(csvOpponentId)
        ) || (Boolean(csvOpponentNorm) && existingOpponentNorm === csvOpponentNorm);
        if (!opponentMatches) continue;

        if (doLineupsMatch(parsedGame, existing?.lineupGalo, catalogs)) {
            return existing;
        }
    }

    return null;
};

const filterNewGamesFromCsvBatch = (games = [], existingJogos = [], catalogs = {}) => {
    const pendingGames = [];
    const ignoredGames = [];

    (games || []).forEach(parsed => {
        const existingJogo = findMatchingExistingGame(parsed, existingJogos, catalogs);
        if (existingJogo) {
            ignoredGames.push({ parsed, existingJogo });
        } else {
            pendingGames.push(parsed);
        }
    });

    return { pendingGames, ignoredGames };
};

if (typeof module !== 'undefined') {
    module.exports = {
        GAME_CSV_HEADERS,
        MATCH_UNIQUE_FIELDS,
        normalizeImportText,
        parseGameCsv,
        parseGamesCsv,
        buildWideLineupPlayers,
        isNotIdentifiedValue,
        parseBrazilianDateToIso,
        seasonFromIsoDate,
        expandPlayerSubstitutionChain,
        parseMandoCell,
        findUniqueByNormalizedName,
        findUniquePlayerForSeason,
        findRegisteredCoachName,
        applyCsvAlias,
        resolveGameCsvAgainstCatalogs,
        normalizeCompetitionForCompare,
        doLineupsMatch,
        findMatchingExistingGame,
        filterNewGamesFromCsvBatch,
        isAtleticoClub
    };
}
