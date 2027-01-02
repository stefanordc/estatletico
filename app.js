// Supabase Initialization
const supabaseUrl = 'https://nmcscyqyodxajlhuxckm.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5tY3NjeXF5b2R4YWpsaHV4Y2ttIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2ODkzMDcsImV4cCI6MjA5MTI2NTMwN30.-idljlDFGF57K75NG2JRXbywQE09tSn-E95dgaG6TeQ';
let supabaseClient = null;
const ADMIN_EMAIL = 'stefanobrunofaria@gmail.com';
const MUTABLE_TABLES = ['adversarios', 'estadios', 'competicoes', 'arbitros', 'jogadores', 'jogos'];

// Foto placeholders
const DEFAULT_PLAYER_PHOTO = 'https://via.placeholder.com/150';
const DEFAULT_REF_PHOTO = 'https://via.placeholder.com/150';
const DEFAULT_CLUB_PHOTO = 'https://via.placeholder.com/100';

const normalizeString = (str) => {
    if (!str) return '';
    return str.toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, "");
};

const parseCurrency = (val) => {
    if (val === undefined || val === null || val === 'N/I' || val === '') return 0;
    if (typeof val === 'number') return val;
    
    // Remove R$, %, espaços e pontos de milhar, mantendo apenas a vírgula para decimal
    let clean = String(val).replace('R$', '').replace('%', '').replace(/\s/g, '');
    
    // Se tem vírgula e ponto, o ponto é milhar e a vírgula é decimal (Padrão BR: 1.234,56)
    if (clean.includes(',') && clean.includes('.')) {
        clean = clean.replace(/\./g, '').replace(',', '.');
    } 
    // Se só tem vírgula, é decimal (1234,56)
    else if (clean.includes(',')) {
        clean = clean.replace(',', '.');
    }
    // Se só tem ponto e parece formato americano ou apenas milhar mal formatado
    // Como o sistema é brasileiro, tratamos pontos isolados como decimais se houver apenas 2 casas após, 
    // ou milhar se for algo como 1.000. Mas o mais seguro é parseFloat direto se não houver vírgula.
    
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
};

// Previne alteração de inputs do tipo número ao rolar o mouse (scroll) de forma global
document.addEventListener('wheel', function(event) {
    if (event.target.tagName === 'INPUT' && event.target.type === 'number') {
        if (document.activeElement === event.target) {
            event.preventDefault();
        }
    }
}, { passive: false });

// Previne alteração de inputs do tipo número ao usar as setas do teclado (ArrowUp/Down) de forma global
document.addEventListener('keydown', function(event) {
    if (event.target.tagName === 'INPUT' && event.target.type === 'number') {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
        }
    }
});

// State Management
const state = {
    adversarios: [],
    estadios: [],
    competicoes: [],
    arbitros: [],
    jogadores: [],
    jogos: [],
    auth: {
        session: null,
        user: null,
        role: 'guest'
    },
    
    // Fixed Configurations
    fixedSeason: localStorage.getItem('fixedSeason')?.replace(/"/g, '') || '',
    isSeasonFixed: localStorage.getItem('isSeasonFixed') === 'true' || false,
    fixedCampeonato: localStorage.getItem('fixedCampeonato')?.replace(/"/g, '') || '',
    isCampeonatoFixed: localStorage.getItem('isCampeonatoFixed') === 'true' || false,
    fixedTecnicoAtle: localStorage.getItem('fixedTecnicoAtle')?.replace(/"/g, '') || 'Jorge Sampaoli',
    isTecnicoFixed: localStorage.getItem('isTecnicoFixed') === 'true' || false,

    currentTab: 'adversarios',
    editingId: null,      // For Cadastros
    editingJogoId: null,  // For Jogos
    // Após importar CSV com Casa/Fora (via Mando), o change do estádio
    // não pode sobrescrever os times pelo mandante cadastrado no estádio.
    csvImportTeamsLocked: false,
    csvImportBatch: null,
    currentCsvResolution: null,
    csvImportAliases: null,
    currentPage: 1,
    rowsPerPage: 50,
    sortConfig: { column: null, direction: 'asc', tableId: null },
    arbTab: 'arbitro',
    advTab: 'clubes',
    statsTab: 'coletivas', // Nova aba padrão para Estatísticas
    advClubePage: 1,
    advTecPage: 1,
    atleTecPage: 1, // Página para a nova aba de técnicos do Atlético
    tecnicosPage: 1, // Página dedicada aos técnicos do Atlético
    jogadoresCurrentPos: 'Geral',
    jogadoresCurrentPage: 1,
    jogadoresFilterDe: '',
    jogadoresFilterAte: '',
    jogadoresFilterNome: '',
    cadastroJogadoresFilters: {
        search: '',
        temporada: '',
        posicao: ''
    },
    isUpdating: false, // Flag para evitar loops de renderização
    
    // Novo estado para filtros multi-seleção
    statsMultiFilters: {
        coletivas: [],
        porFase: [],
        individuais: [],
        tecnicos: []
    },
    isFormActive: false // Flag de segurança para bloquear exclusões durante edição
};

// Uma busca iniciada antes de um cadastro não pode apagar o item recém-criado
// quando a resposta antiga chegar ao navegador.
const tableDataVersions = Object.fromEntries(MUTABLE_TABLES.map(table => [table, 0]));
const markTableDataChanged = (table) => {
    window._autocompleteLookupCache?.delete(state[table]);
    if (table === 'jogadores') {
        playerSeasonLookups.clear();
        playerGlobalIndex = null;
    }
    if (Object.prototype.hasOwnProperty.call(tableDataVersions, table)) {
        tableDataVersions[table] += 1;
    }
};

// Cache para estatísticas pesadas para evitar travamentos
const statsCache = {
    atleticoTecnicos: null,
    coletivas: {},
    artilheiros: null,
    cartoes: null,
    lastUpdate: 0
};

const invalidateCache = () => {
    statsCache.atleticoTecnicos = null;
    statsCache.coletivas = {};
    statsCache.artilheiros = null;
    statsCache.cartoes = null;
    statsCache.lastUpdate = Date.now();
};

const debounce = (func, wait) => {
    let timeout;
    return (...args) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => func(...args), wait);
    };
};

const inputRenderTimers = new Map();
const scheduleInputRender = (key, render, wait = 120) => {
    const previousTimer = inputRenderTimers.get(key);
    if (previousTimer) clearTimeout(previousTimer);
    const timer = setTimeout(() => {
        if (inputRenderTimers.get(key) !== timer) return;
        inputRenderTimers.delete(key);
        render();
    }, wait);
    inputRenderTimers.set(key, timer);
};
const cancelScheduledInputRenders = () => {
    inputRenderTimers.forEach(timer => clearTimeout(timer));
    inputRenderTimers.clear();
};

const showToast = (message, type = 'error') => {
    const existing = document.getElementById('app-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'app-toast';
    toast.style.cssText = `
        position: fixed; bottom: 2rem; right: 2rem; z-index: 99999;
        padding: 1rem 1.5rem; border-radius: 10px; max-width: 380px;
        font-size: 0.88rem; font-weight: 500; box-shadow: 0 8px 25px rgba(0,0,0,0.15);
        background: ${type === 'error' ? '#e74c3c' : '#2ecc71'};
        color: white; animation: slideInRight 0.3s ease;
        display: flex; align-items: flex-start; gap: 0.8rem;
    `;
    toast.innerHTML = `<i class="fas fa-${type === 'error' ? 'exclamation-circle' : 'check-circle'}"></i><span>${message}</span>`;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 5000);
};

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const isAdmin = () => normalizeEmail(state.auth.user?.email) === ADMIN_EMAIL;

const requireAdmin = (message = 'Apenas o administrador pode alterar dados.') => {
    if (isAdmin()) return true;
    showToast(message, 'error');
    return false;
};

const getInitials = (email) => {
    const clean = normalizeEmail(email);
    if (!clean) return '--';
    const namePart = clean.split('@')[0].replace(/[._-]+/g, ' ').trim();
    const parts = namePart.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
};

const setAuthMessage = (message = '', type = '') => {
    const messageEl = document.getElementById('auth-message');
    if (!messageEl) return;
    messageEl.textContent = message;
    messageEl.classList.remove('error', 'success');
    if (type) messageEl.classList.add(type);
};

const applyPermissionUI = () => {
    const admin = isAdmin();
    document.querySelectorAll('.nav-item[data-page="cadastros"]').forEach(item => {
        item.classList.toggle('hidden', !admin);
    });
    document.getElementById('btn-novo-jogo')?.classList.toggle('hidden', !admin);
};

const updateAuthSession = (session) => {
    if (!session) window.EstatleticoVisits?.reset();
    state.auth.session = session || null;
    state.auth.user = session?.user || null;
    state.auth.role = state.auth.user ? (isAdmin() ? 'admin' : 'user') : 'guest';
    syncAuthUI();
};

const syncAuthUI = () => {
    const logged = !!state.auth.user;
    const admin = isAdmin();
    const authScreen = document.getElementById('auth-screen');
    document.body.classList.toggle('auth-pending', !logged);
    document.body.classList.toggle('app-ready', logged);
    document.body.classList.toggle('role-admin', logged && admin);
    document.body.classList.toggle('role-user', logged && !admin);
    authScreen?.classList.toggle('hidden', logged);

    const email = state.auth.user?.email || '';
    const userInfo = document.querySelector('.user-info');
    const nameEl = document.getElementById('user-profile-name') || userInfo?.querySelector('p');
    const emailEl = document.getElementById('user-profile-email') || userInfo?.querySelector('span');
    const roleEl = document.getElementById('user-profile-role');
    const avatarEl = document.getElementById('user-avatar');

    if (nameEl) nameEl.textContent = state.auth.user?.user_metadata?.name || state.auth.user?.user_metadata?.full_name || (admin ? 'Administrador' : 'Usuário');
    if (emailEl) emailEl.textContent = email;
    if (roleEl) roleEl.textContent = admin ? 'Admin' : 'Usuário';
    if (avatarEl) avatarEl.textContent = getInitials(email);

    if (logged && !admin) {
        const page = window.location.hash.replace('#', '').split('/')[0];
        if (['cadastros', 'novo-jogo'].includes(page)) {
            history.replaceState(null, '', '#dashboard');
        }
    }

    applyPermissionUI();
    window.EstatleticoSettings?.syncPermissions();
};

const setAuthMode = (mode) => {
    const nextMode = mode === 'signup' ? 'signup' : 'signin';
    const form = document.getElementById('auth-form');
    const submit = document.getElementById('auth-submit');
    const password = document.getElementById('auth-password');
    const confirmGroup = document.getElementById('auth-confirm-group');
    const confirmPassword = document.getElementById('auth-password-confirm');

    document.querySelectorAll('.auth-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.authMode === nextMode);
    });

    if (form) form.dataset.mode = nextMode;
    if (submit) submit.textContent = nextMode === 'signup' ? 'Criar senha' : 'Entrar';
    if (password) password.autocomplete = nextMode === 'signup' ? 'new-password' : 'current-password';
    if (confirmGroup) confirmGroup.classList.toggle('hidden', nextMode !== 'signup');
    if (confirmPassword) {
        confirmPassword.required = nextMode === 'signup';
        confirmPassword.value = '';
    }
    setAuthMessage();
};

const setupAuthUI = () => {
    document.querySelectorAll('.auth-tab').forEach(tab => {
        if (tab.dataset.bound) return;
        tab.dataset.bound = 'true';
        tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
    });

    const form = document.getElementById('auth-form');
    if (!form || form.dataset.bound) return;
    form.dataset.bound = 'true';
    form.dataset.mode = form.dataset.mode || 'signin';

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!supabaseClient) {
            setAuthMessage('Supabase não foi carregado.', 'error');
            return;
        }

        const email = normalizeEmail(document.getElementById('auth-email')?.value);
        const password = document.getElementById('auth-password')?.value || '';
        const confirmPassword = document.getElementById('auth-password-confirm')?.value || '';
        const mode = form.dataset.mode === 'signup' ? 'signup' : 'signin';
        const submit = document.getElementById('auth-submit');
        const originalText = submit?.textContent || '';

        if (mode === 'signup' && password !== confirmPassword) {
            setAuthMessage('As senhas não conferem.', 'error');
            return;
        }

        if (submit) {
            submit.disabled = true;
            submit.textContent = mode === 'signup' ? 'Criando...' : 'Entrando...';
        }
        setAuthMessage();

        try {
            let response;
            if (mode === 'signup') {
                response = await supabaseClient.auth.signUp({ email, password });
                if (response.error) throw response.error;

                if (!response.data?.session) {
                    const loginResponse = await supabaseClient.auth.signInWithPassword({ email, password });
                    if (loginResponse.error) {
                        setAuthMessage('Cadastro criado, mas o Supabase ainda exige confirmação de e-mail para liberar o login automático.', 'success');
                        return;
                    }
                    response = loginResponse;
                }
            } else {
                response = await supabaseClient.auth.signInWithPassword({ email, password });
            }

            if (response.error) throw response.error;

            const session = response.data?.session || null;
            if (session) {
                updateAuthSession(session);
                setAuthMessage('Acesso liberado.', 'success');
                window.location.reload();
                return;
            }

            setAuthMessage('Cadastro criado, mas o Supabase ainda exige confirmação de e-mail para liberar o login.', 'success');
        } catch (error) {
            console.error('Auth error:', error);
            setAuthMessage(error.message || 'Não foi possível autenticar.', 'error');
        } finally {
            if (submit) {
                submit.disabled = false;
                submit.textContent = originalText || (mode === 'signup' ? 'Criar senha' : 'Entrar');
            }
        }
    });
};

window.logoutEstatletico = async () => {
    try {
        if (supabaseClient) await supabaseClient.auth.signOut();
    } catch (error) {
        console.error('Logout error:', error);
    } finally {
        updateAuthSession(null);
        window.location.reload();
    }
};

const saveData = async (key, data) => {
    try {
        if (!supabaseClient) {
            throw new Error('A conexão com a aplicação ainda não foi iniciada. Aguarde alguns segundos e tente novamente.');
        }
        if (MUTABLE_TABLES.includes(key) && !requireAdmin()) {
            throw new Error('Permissão negada.');
        }
        if (['adversarios', 'estadios', 'competicoes', 'arbitros', 'jogadores', 'jogos'].includes(key)) {
            markTableDataChanged(key);
            // Cópia defensiva para remover colunas que podem não existir no Supabase ainda
            const safeData = data.map(item => {
                const safeItem = { ...item };
                if (key === 'jogadores') {
                    delete safeItem.foraDoElenco;
                }
                return safeItem;
            });

            const { error } = await supabaseClient.from(key).upsert(safeData);
            if (error) {
                console.error('Erro ao salvar dados:', error);
                throw new Error(error.message || `O banco recusou o cadastro de ${key}.`);
            } else {
                const mediaCol = window.EstatleticoSync?.MEDIA_COLUMN?.[key];
                if (mediaCol) {
                    data.forEach(item => {
                        if (item?.id === undefined || item?.id === null) return;
                        const descriptor = Object.getOwnPropertyDescriptor(item, mediaCol);
                        const mKey = window.EstatleticoSync.mediaKey(key, item.id);
                        if (descriptor && !descriptor.get && descriptor.value !== undefined) {
                            mediaValues.set(mKey, descriptor.value || '');
                            void idbCache.set(`estatletico_media:${mKey}`, { value: descriptor.value || '' });
                        } else {
                            invalidateMedia(key, item.id);
                        }
                    });
                }
                invalidateCache(); // Invalida o cache ao salvar no banco
                void saveTableSnapshotToCache(key);
            }
        } else {
            localStorage.setItem(key, typeof data === 'string' ? data : JSON.stringify(data));
        }
    } catch (e) {
        console.error('Network/Internal Error:', e);
        if (e.message === 'Permissão negada.') {
            throw e;
        }
        showToast(`Não foi possível salvar: ${e.message || 'erro desconhecido.'}`);
        throw e;
    }
};



// SVG Icons
const WHISTLE_SVG = `<svg class="whistle-icon" viewBox="0 0 512 512"><path d="M432 128H288v48h144a16 16 0 0 1 16 16v32a16 16 0 0 1-16 16h-48v48h48a64 64 0 0 0 64-64v-32a64 64 0 0 0-64-64zM240 128H64a64 64 0 0 0-64 64v128a64 64 0 0 0 64 64h176v-48h-16v-48h16v-48h-16v-48h16V128zM96 240a16 16 0 1 1 16-16 16 16 0 0 1-16 16z"/></svg>`;

// Helpers
const compressImage = (base64Str, maxWidth = 400, quality = 0.7) => {
    return new Promise((resolve) => {
        const img = new Image();
        img.src = base64Str;
        img.onload = () => {
            const canvas = document.createElement('canvas');
            let width = img.width;
            let height = img.height;
            if (width > maxWidth) {
                height *= maxWidth / width;
                width = maxWidth;
            }
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
    });
};

const calculateAge = (birthDate, targetDateStr = new Date().toISOString().split('T')[0]) => {
    if (!birthDate || birthDate === 'N/I') return 'N/I';
    const birth = new Date(birthDate);
    if (isNaN(birth.getTime())) return 'N/I';
    const target = new Date(targetDateStr);
    let age = target.getFullYear() - birth.getFullYear();
    const m = target.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && target.getDate() < birth.getDate())) {
        age--;
    }
    return isNaN(age) ? 'N/I' : age;
};

const calculateAgeAtEndOfYear = (birthDate, year) => {
    if (!birthDate) return 'N/I';
    if(isNaN(year)) return 'N/I';
    const birth = new Date(birthDate);
    return year - birth.getFullYear();
};

const isAtletico = (teamName) => ['atlético', 'atletico', 'atlético-mg', 'atletico-mg'].includes(String(teamName || '').trim().toLowerCase());

const isUsableMediaSrc = (src) => {
    if (!src) return false;
    const value = String(src);
    return !value.includes('via.placeholder.com')
        && value !== DEFAULT_CLUB_PHOTO
        && value !== DEFAULT_REF_PHOTO
        && value !== DEFAULT_PLAYER_PHOTO;
};

const getClubCrest = (clubName) => {
    // O SVG do projeto é apenas o ícone do portal; o PNG contém o escudo
    // completo do Atlético e é a fonte correta para esta exibição.
    if (isAtletico(clubName)) return 'favicon.png.png';
    const club = state.adversarios.find(item => normalizeString(item.clube) === normalizeString(clubName));
    return isUsableMediaSrc(club?.escudo) ? club.escudo : '';
};

const updateGameClubCrest = (inputId) => {
    const input = document.getElementById(inputId);
    const crest = document.getElementById(`${inputId}-crest`);
    if (!input || !crest) return;

    const clubName = input.value;
    if (isAtletico(clubName)) {
        crest.hidden = false;
        crest.src = 'favicon.png.png';
        return;
    }

    const club = state.adversarios.find(item => normalizeString(item.clube) === normalizeString(clubName));
    const cachedSrc = getClubCrest(clubName);
    crest.hidden = !cachedSrc;
    if (cachedSrc) crest.src = cachedSrc;
    else crest.removeAttribute('src');

    // Com o formulário aberto o reload global de mídia é bloqueado; por isso
    // buscamos o escudo do cadastro e atualizamos o preview localmente.
    if (club?.id != null && window.EstatleticoSync?.MEDIA_COLUMN?.adversarios) {
        void requestMedia('adversarios', club.id).then(photo => {
            if (!input.isConnected || normalizeString(input.value) !== normalizeString(clubName)) return;
            if (!isUsableMediaSrc(photo)) return;
            crest.hidden = false;
            crest.src = photo;
        }).catch(error => console.warn('Não foi possível carregar o escudo do clube.', error));
    }
};

const updateGameClubCrests = () => {
    updateGameClubCrest('game-casa');
    updateGameClubCrest('game-fora');
};

const updateGameStadiumPhoto = () => {
    const input = document.getElementById('game-estadio');
    const photo = document.getElementById('game-estadio-photo');
    if (!input || !photo) return;

    const stadiumName = input.value;
    const stadium = state.estadios.find(item => normalizeString(item.nome) === normalizeString(stadiumName));
    if (!stadium) {
        photo.hidden = true;
        photo.removeAttribute('src');
        return;
    }

    const cachedSrc = isUsableMediaSrc(stadium.foto) ? stadium.foto : '';
    photo.hidden = !cachedSrc;
    if (cachedSrc) photo.src = cachedSrc;
    else photo.removeAttribute('src');

    if (stadium.id != null && window.EstatleticoSync?.MEDIA_COLUMN?.estadios) {
        void requestMedia('estadios', stadium.id).then(loaded => {
            if (!input.isConnected || normalizeString(input.value) !== normalizeString(stadiumName)) return;
            if (!isUsableMediaSrc(loaded)) return;
            photo.hidden = false;
            photo.src = loaded;
        }).catch(error => console.warn('Não foi possível carregar a foto do estádio.', error));
    }
};

// O ID é a referência canônica nos dados de jogo. O nome continua salvo apenas
// para exibição e compatibilidade com os jogos cadastrados antes desta mudança.
const getSelectedPlayer = (input, season) => {
    const selectedId = input?.dataset?.jogadorId;
    if (selectedId) {
        const byId = state.jogadores.find(p => String(p.id) === String(selectedId));
        if (byId) return byId;
    }

    // Compatibilidade para um cadastro legado: só infere o ID quando o nome é
    // inequivocamente único na temporada. Nunca escolhe arbitrariamente.
    const candidates = state.jogadores.filter(p =>
        p.nome_guerra === input?.value && String(p.temporada) === String(season) && p.posicao !== 'Técnico'
    );
    return candidates.length === 1 ? candidates[0] : null;
};

// Ao editar um jogo, a escalação já traz o identificador global salvo no JSON.
// Ele continua válido mesmo que a consulta dos jogadores da temporada falhe ou
// ainda esteja carregando no navegador.
const getSelectedPlayerGlobalId = (input, season) => {
    return getSelectedPlayer(input, season)?.id_jogador
        || input?.dataset?.globalJogadorId
        || null;
};

// A chave de escalação prioriza o identificador global, mas usa o ID da linha
// como reserva para cadastros históricos que ainda não receberam id_jogador.
// Isso permite ocultar o atleta nas sugestões antes mesmo da migração completa.
const getPlayerSelectionKey = (player) => {
    if (!player) return null;
    if (player.id_jogador) return `global:${player.id_jogador}`;
    if (player.id) return `registro:${player.id}`;
    return null;
};

const getSelectedLineupPlayerKey = (input, season) => {
    if (input?.dataset?.selectedPlayerKey) return input.dataset.selectedPlayerKey;
    const selectedPlayer = getSelectedPlayer(input, season);
    if (selectedPlayer) return getPlayerSelectionKey(selectedPlayer);
    if (input?.dataset?.globalJogadorId) return `global:${input.dataset.globalJogadorId}`;
    if (input?.dataset?.jogadorId) return `registro:${input.dataset.jogadorId}`;
    return null;
};

const setSelectedLineupPlayerKey = (input, player) => {
    if (!input) return;
    const key = getPlayerSelectionKey(player)
        || (input.dataset.globalJogadorId ? `global:${input.dataset.globalJogadorId}` : null)
        || (input.dataset.jogadorId ? `registro:${input.dataset.jogadorId}` : null);
    if (key) input.dataset.selectedPlayerKey = key;
};

// Jogos antigos podem conter apenas o texto do atleta. Neste caso, nome de
// guerra + posição impede que ele reapareça enquanto a escalação estiver aberta.
const getLineupPlayerDisplayKey = (input) => {
    const row = input?.closest('tr');
    const name = normalizeString(input?.value);
    const position = normalizeString(row?.querySelector('.pos-inp')?.value);
    return name && position && position !== '-' ? `${name}|${position}` : null;
};

const getPlayerDisplayKey = (player) => {
    const name = normalizeString(player?.nome_guerra);
    const position = normalizeString(player?.posicao);
    return name && position ? `${name}|${position}` : null;
};

const getPlayerFromGameReference = (reference, season) => {
    const byGlobalId = state.jogadores.find(p =>
        String(p.id_jogador) === String(reference?.idJogador)
        && String(p.temporada) === String(season)
    );
    if (byGlobalId) return byGlobalId;

    // Compatibilidade de leitura para jogos ainda não migrados. Este ID nunca
    // volta a ser gravado no JSON da partida.
    const byLegacyId = state.jogadores.find(p => String(p.id) === String(reference?.jogadorId));
    if (byLegacyId) return byLegacyId;

    const byName = state.jogadores.filter(p =>
        p.nome_guerra === reference?.jogador && String(p.temporada) === String(season)
    );
    return byName.length === 1 ? byName[0] : null;
};

let playerGlobalIndex = null;
const getPlayerByGlobalId = (idJogador, season = null) => {
    if (!idJogador) return null;
    if (!playerGlobalIndex) {
        playerGlobalIndex = new Map();
        state.jogadores.forEach(player => {
            const key = String(player.id_jogador);
            if (!playerGlobalIndex.has(key)) playerGlobalIndex.set(key, []);
            playerGlobalIndex.get(key).push(player);
        });
    }

    const samePlayer = playerGlobalIndex.get(String(idJogador)) || [];
    if (!samePlayer.length) return null;
    return samePlayer.find(player => season !== null && String(player.temporada) === String(season)) || samePlayer[0];
};

const getAdversarioDoJogo = (casa, fora) => {
    const adversarioNome = isAtletico(casa) ? fora : casa;
    return state.adversarios.find(a => a.clube === adversarioNome)
        || state.adversarios.find(a => normalizeString(a.clube) === normalizeString(adversarioNome))
        || null;
};

const convertMatchTime = (inputVal) => {
    let m = parseInt(inputVal);
    if (isNaN(m)) return { min: '', tempo: 1 };
    if (m > 45) {
        return { min: m - 45, tempo: 2 };
    }
    return { min: m, tempo: 1 };
};

const currencyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const attendanceFormatter = new Intl.NumberFormat('pt-BR');
const revenueFormatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatCurrency = (val) => {
    if (val === 'N/I' || val === null || val === undefined) return 'N/I';
    const num = parseFloat(val);
    if (isNaN(num)) return 'N/I';
    return currencyFormatter.format(num);
};

const formatPublico = (val) => {
    if (val === 'N/I' || val === null || val === undefined || val === '') return 'N/I';
    let num;
    if (typeof val === 'number') {
        num = Math.floor(val);
    } else {
        const clean = String(val).replace(/\./g, '').replace(',', '.').replace(/[^\d]/g, '');
        num = parseInt(clean) || 0;
    }
    return attendanceFormatter.format(num);
};

const formatRenda = (val) => {
    if (val === 'N/I' || val === null || val === undefined || val === '') return 'N/I';
    const num = parseCurrency(val);
    if (isNaN(num)) return 'N/I';
    return revenueFormatter.format(num);
};

const renderTableLegend = (siglas = []) => {
    const definitions = {
        'J': 'Jogos',
        'V': 'Vitórias',
        'E': 'Empates',
        'D': 'Derrotas',
        'GM': 'Gols Marcados',
        'GS': 'Gols Sofridos',
        'CS': 'Clean Sheets (Jogos sem sofrer gols)',
        'CG': 'Clean Goals (Jogos sem marcar gols)',
        'CA': 'Cartão Amarelo',
        'CV': 'Cartão Vermelho',
        'Aprov': 'Aproveitamento',
        'MGm': 'Média de Gols Marcados',
        'MGs': 'Média de Gols Sofridos',
        'SG': 'Saldo de Gols',
        'Pts': 'Pontos',
        'GP': 'Gols Pró',
        'GC': 'Gols Contra',
        'CA(G)': 'Amarelos Galo',
        'CV(G)': 'Vermelhos Galo',
        'CA(A)': 'Amarelos Adv',
        'CV(A)': 'Vermelhos Adv'
    };

    const items = siglas.map(s => {
        const def = definitions[s];
        return def ? `<div class="legend-item"><b>${s}:</b> ${def}</div>` : '';
    }).filter(Boolean).join('');

    return items ? `<div class="table-legend">${items}</div>` : '';
};

// --- Multi-Select Logic ---
window._msCallbacks = window._msCallbacks || {};
window._msInitialized = window._msInitialized || {};

const initMultiSelect = (containerId, options, tabKey, callback) => {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Registra o callback
    if (callback) {
        window._msCallbacks[containerId] = callback;
    }

    // Inicializa o estado se vazio (Todos marcados por padrão), MAS SÓ UMA VEZ!
    if (!window._msInitialized[tabKey]) {
        if (!state.statsMultiFilters[tabKey] || state.statsMultiFilters[tabKey].length === 0) {
            state.statsMultiFilters[tabKey] = ['Todos', ...options];
        }
        window._msInitialized[tabKey] = true;
    } else if (state.statsMultiFilters[tabKey]?.includes('Todos')) {
        state.statsMultiFilters[tabKey] = ['Todos', ...options];
    }

    // Só re-renderiza o DOM inteiro caso as opções disponíveis tenham mudado (ex: mudança de ano)
    const newOptionsStr = JSON.stringify(options);
    if (container.dataset.renderedOptions === newOptionsStr && container.querySelector('.multi-select-dropdown')) {
        if (window.updateMultiSelectUI) window.updateMultiSelectUI(containerId, tabKey);
    } else {
        container.dataset.renderedOptions = newOptionsStr;
        renderMultiSelect(containerId, options, tabKey);
    }
    
    // Fechar dropdown ao clicar fora
    const clickHandler = (e) => {
        if (!container.contains(e.target)) {
            container.classList.remove('open');
        }
    };
    
    // Remove listener antigo se existir para evitar duplicatas
    document.removeEventListener('click', container._msClickHandler);
    container._msClickHandler = clickHandler;
    document.addEventListener('click', clickHandler);
};

const renderMultiSelect = (containerId, options, tabKey) => {
    const container = document.getElementById(containerId);
    if (!container) return;

    const selected = state.statsMultiFilters[tabKey] || [];
    const isAllSelected = selected.includes('Todos');
    
    let summaryText = "";
    if (isAllSelected) {
        summaryText = "Todos selecionados";
    } else if (selected.length === 0) {
        summaryText = "Nenhum selecionado";
    } else {
        summaryText = selected.length === 1 ? selected[0] : `${selected.length} selecionados`;
    }

    const safeOptions = JSON.stringify(options).replace(/"/g, '&quot;');

    container.innerHTML = `
        <div class="multi-select-trigger" onclick="this.parentElement.classList.toggle('open')">
            <span class="multi-select-summary">${summaryText}</span>
            <i class="fas fa-chevron-down"></i>
        </div>
        <div class="multi-select-dropdown">
            ${options.length > 5 ? `
            <div style="padding: 0.5rem; position: sticky; top: 0; background: var(--surface-color); z-index: 2; border-bottom: 1px solid var(--border-color);">
                <input type="text" placeholder="Buscar..." class="ms-search-input" onkeyup="filterMultiSelect(this)" onclick="event.stopPropagation()" style="width: 100%; border-radius: 4px; border: 1px solid var(--border-color); padding: 0.3rem 0.5rem; background: var(--bg-color); color: var(--text-main);">
            </div>
            ` : ''}
            <div class="multi-select-option all-option" onclick="event.stopPropagation(); toggleMultiSelectAll('${tabKey}', '${containerId}', ${safeOptions})">
                <input type="checkbox" ${isAllSelected ? 'checked' : ''} onclick="event.preventDefault()">
                <span>Todos</span>
            </div>
            ${options.map(opt => `
                <div class="multi-select-option" onclick="event.stopPropagation(); toggleMultiSelectOption('${tabKey}', '${opt.replace(/'/g, "\\'")}', '${containerId}', ${safeOptions})">
                    <input type="checkbox" ${selected.includes(opt) ? 'checked' : ''} onclick="event.preventDefault()">
                    <span>${opt}</span>
                </div>
            `).join('')}
        </div>
    `;
};

window.filterMultiSelect = (inputEl) => {
    const term = inputEl.value.toLowerCase();
    const dropdown = inputEl.closest('.multi-select-dropdown');
    const options = dropdown.querySelectorAll('.multi-select-option:not(.all-option)');
    options.forEach(opt => {
        const text = opt.innerText.toLowerCase();
        opt.style.display = text.includes(term) ? 'flex' : 'none';
    });
};

window.updateMultiSelectUI = (containerId, tabKey) => {
    const container = document.getElementById(containerId);
    if (!container) return;
    
    const selected = state.statsMultiFilters[tabKey] || [];
    const isAllSelected = selected.includes('Todos');
    
    let summaryText = "";
    if (isAllSelected) {
        summaryText = "Todos selecionados";
    } else if (selected.length === 0) {
        summaryText = "Nenhum selecionado";
    } else {
        summaryText = selected.length === 1 ? selected[0] : `${selected.length} selecionados`;
    }
    
    const summarySpan = container.querySelector('.multi-select-summary');
    if (summarySpan) summarySpan.textContent = summaryText;
    
    const allCheckbox = container.querySelector('.all-option input[type="checkbox"]');
    if (allCheckbox) allCheckbox.checked = isAllSelected;
    
    const optionDivs = container.querySelectorAll('.multi-select-option:not(.all-option)');
    optionDivs.forEach(div => {
        const span = div.querySelector('span');
        const checkbox = div.querySelector('input[type="checkbox"]');
        if (span && checkbox) {
            checkbox.checked = selected.includes(span.textContent);
        }
    });
};

window.toggleMultiSelectAll = (tabKey, containerId, allOptions) => {
    const current = state.statsMultiFilters[tabKey] || [];
    if (current.includes('Todos')) {
        state.statsMultiFilters[tabKey] = [];
    } else {
        state.statsMultiFilters[tabKey] = ['Todos', ...allOptions];
    }
    window.updateMultiSelectUI(containerId, tabKey);
    const cb = window._msCallbacks[containerId];
    if (cb) cb();
};

window.toggleMultiSelectOption = (tabKey, option, containerId, allOptions) => {
    let current = state.statsMultiFilters[tabKey] || [];
    
    if (current.includes('Todos')) {
        // Se tinha 'Todos', significa que todos estavam selecionados,
        // então agora teremos todos EXCETO o que a pessoa acabou de clicar para desmarcar.
        current = allOptions.filter(item => item !== option);
    } else {
        if (current.includes(option)) {
            current = current.filter(item => item !== option);
        } else {
            current.push(option);
        }
    }

    if (allOptions.length > 0 && allOptions.every(opt => current.includes(opt))) {
        current = ['Todos', ...allOptions];
    }

    state.statsMultiFilters[tabKey] = current;
    window.updateMultiSelectUI(containerId, tabKey);
    const cb = window._msCallbacks[containerId];
    if (cb) cb();
};


// UI Elements
const tabContent = document.getElementById('tab-content');
const tabButtons = document.querySelectorAll('.tab-btn');
const modalContainer = document.getElementById('modal-container');
const novoJogoContainer = document.getElementById('novo-jogo-container');

// Fecha sempre o pop-up visível que estiver acima dos demais. O seletor cobre
// os modais de consulta e o formulário rápido; os futuros pop-ups devem usar
// uma dessas mesmas classes para herdar este comportamento.
const closeTopPopup = () => {
    const popups = Array.from(document.querySelectorAll('#quick-add-modal, .modal-overlay'))
        .filter(popup => !popup.hidden && getComputedStyle(popup).display !== 'none');

    if (!popups.length) return false;

    const topPopup = popups.reduce((top, popup) => {
        const topZIndex = Number.parseInt(getComputedStyle(top).zIndex, 10) || 0;
        const popupZIndex = Number.parseInt(getComputedStyle(popup).zIndex, 10) || 0;
        return popupZIndex >= topZIndex ? popup : top;
    });
    topPopup.remove();
    return true;
};

document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' && event.key !== 'Esc') return;
    if (closeTopPopup()) event.preventDefault();
});

// Navigation
const showSection = (sectionId, skipHashUpdate = false) => {
    cancelScheduledInputRenders();
    if (['cadastros', 'novo-jogo'].includes(sectionId) && !isAdmin()) {
        showToast('Apenas o administrador pode acessar esta página.', 'error');
        sectionId = 'dashboard';
        skipHashUpdate = false;
    }

    document.querySelectorAll('.page-section').forEach(s => s.classList.add('hidden'));
    const section = document.getElementById(`${sectionId}-section`);
    if (section) section.classList.remove('hidden');
    if (section) void window.EstatleticoVisits?.record(sectionId);

    document.querySelectorAll('.nav-item').forEach(i => {
        i.classList.toggle('active', i.dataset.page === sectionId);
    });

    if (!skipHashUpdate) {
        const newHash = '#' + sectionId;
        if (window.location.hash !== newHash) history.replaceState(null, '', newHash);
    }

    // Close mobile menu on navigation
    if (window.innerWidth <= 1024) {
        document.querySelector('.sidebar')?.classList.remove('active');
        document.getElementById('sidebar-overlay')?.classList.remove('active');
    }

    if (sectionId === 'jogos') renderJogos();
    if (sectionId === 'dashboard') renderDashboard();
    if (sectionId === 'arbitragem') renderArbitragem();
    if (sectionId === 'equipe-arbitragem') renderEquipeArbitragem();
    if (sectionId === 'artilheiros') renderArtilheiros();
    if (sectionId === 'cartoes') renderCartoes();
    if (sectionId === 'configuracoes') window.EstatleticoSettings?.render();
    if (sectionId === 'adversarios') {
        // Garante que a aba correta fique visível ao navegar para Adversários
        window.changeAdvTab(state.advTab || 'clubes');
    }
    if (sectionId === 'tecnicos') renderTecnicosPage();
    if (sectionId === 'estatisticas') {
        const hashTab = window.location.hash.replace('#', '').split('/')[1];
        const hasValidSubTab = skipHashUpdate && ['coletivas', 'por-fase', 'individuais', 'tecnicos'].includes(hashTab);
        if (!hasValidSubTab) {
            const firstTab = document.querySelector('#estatisticas-section .tabs-container .tab-btn');
            if (firstTab && !firstTab.classList.contains('active')) firstTab.click();
            else renderEstatisticas();
        }
    }
    if (sectionId === 'publico-renda') {
        const firstTab = document.querySelector('#publico-renda-section .tabs-container .tab-btn');
        if (firstTab && !firstTab.classList.contains('active')) firstTab.click();
        else renderPublicoRenda();
    }
    if (sectionId === 'comparativo') renderComparativo();
    if (sectionId === 'jogadores-page') renderJogadoresPage();
    if (sectionId === 'curiosidades') renderCuriosidades();
};

// RENDERING CADASTROS
const renderTab = (tabName) => {
    if (!isAdmin()) {
        showSection('dashboard');
        return;
    }

    state.currentTab = tabName;
    tabContent.innerHTML = '';
    // Update URL hash to reflect tab
    const newHash = '#cadastros/' + tabName;
    if (window.location.hash !== newHash) history.replaceState(null, '', newHash);
    switch(tabName) {
        case 'adversarios': renderAdversarios(); break;
        case 'estadios': renderEstadios(); break;
        case 'competicoes': renderCompeticoes(); break;
        case 'arbitros': renderArbitros(); break;
        case 'jogadores': renderJogadores(); break;
    }
};

const renderAdversarios = () => {
    tabContent.innerHTML = `
        <div class="card">
            <div class="card-title"><i class="fas fa-plus"></i> ${state.editingId ? 'Editar' : 'Cadastrar Novo'} Adversário</div>
            <form id="form-adversarios" autocomplete="off">
                <div class="form-grid">
                    <div class="form-group"><label>Clube *</label><input type="text" name="clube" required></div>
                    <div class="form-group"><label>Estado *</label><input type="text" name="estado" required></div>
                    <div class="form-group"><label>País *</label><input type="text" name="pais" value="Brasil" required></div>
                </div>
                <div class="form-group" style="margin-bottom: 1.5rem;"><label>Escudo (Cole)</label><div class="paste-area" id="paste-area-adversario">Ctrl+V</div><input type="hidden" name="escudo" id="escudo-input-adversario"></div>
                <button type="submit" class="btn-primary">${state.editingId ? 'Atualizar' : 'Cadastrar'}</button>
            </form>
        </div>
        <div class="list-container">
            <div class="list-header"><h3>Adversários (${state.adversarios.length})</h3><div class="search-container"><i class="fas fa-search"></i><input type="text" id="search-input" placeholder="Buscar..."></div></div>
            <table class="data-table"><thead><tr><th>Escudo</th><th>Clube</th><th>Estado</th><th>País</th><th>Ações</th></tr></thead>
            <tbody id="table-body-adversarios">${renderTableRows('adversarios')}</tbody></table>
        </div>
    `;
    setupPasteHandler('paste-area-adversario', 'escudo-input-adversario');
    document.getElementById('form-adversarios').addEventListener('submit', (e) => {
        e.preventDefault(); const fd = new FormData(e.target);
        const clubeNome = fd.get('clube');
        const isDuplicate = state.adversarios.some(a => a.clube.toLowerCase() === clubeNome.toLowerCase() && a.id !== state.editingId);
        if (isDuplicate) {
            showToast('Já existe um clube cadastrado com este nome.', 'error');
            return;
        }

        const item = { id: state.editingId || Date.now(), clube: clubeNome, estado: fd.get('estado'), pais: fd.get('pais'), escudo: fd.get('escudo') || 'https://via.placeholder.com/32' };
        if (state.editingId) { state.adversarios[state.adversarios.findIndex(i => i.id === state.editingId)] = item; state.editingId = null; }
        else state.adversarios.push(item);
        saveData('adversarios', [item]); renderTab('adversarios');
    });
    handleSearch('adversarios');
    hydrateCadastroMediaImages(document.getElementById('table-body-adversarios'));
};

const renderEstadios = () => {
    const opts = state.adversarios.map(adv => `<option value="${adv.clube}">${adv.clube}</option>`).join('');
    tabContent.innerHTML = `
        <div class="card">
            <div class="card-title"><i class="fas fa-plus"></i> ${state.editingId ? 'Editar' : 'Cadastrar Novo'} Estádio</div>
            <form id="form-estadios" autocomplete="off">
                <div class="form-grid">
                    <div class="form-group"><label>Nome *</label><input type="text" name="nome" required></div>
                    <div class="form-group"><label>Estado *</label><input type="text" name="estado" required></div>
                    <div class="form-group"><label>País *</label><input type="text" name="pais" value="Brasil" required></div>
                </div>
                <div class="form-grid">
                    <div class="form-group"><label>Mandante</label><div class="autocomplete-container"><input type="text" name="mandante" id="estadio-mandante" placeholder="Digite o mandante..." value="${state.editingId ? state.estadios.find(i => i.id === state.editingId).mandante : ''}"></div></div>
                    <div class="form-group"><label>Foto (Cole)</label><div class="paste-area" id="paste-area-estadio">Ctrl+V aqui</div><input type="hidden" name="foto" id="foto-input"></div>
                </div>
                <button type="submit" class="btn-primary">${state.editingId ? 'Atualizar' : 'Cadastrar'}</button>
            </form>
        </div>
        <div class="list-container">
            <div class="list-header"><h3>Estádios (${state.estadios.length})</h3><div class="search-container"><i class="fas fa-search"></i><input type="text" id="search-input" placeholder="Buscar..."></div></div>
            <table class="data-table"><thead><tr><th>Foto</th><th>Nome</th><th>Estado</th><th>Mandante</th><th>Ações</th></tr></thead>
            <tbody id="table-body-estadios">${renderTableRows('estadios')}</tbody></table>
        </div>
    `;
    setupPasteHandler('paste-area-estadio', 'foto-input');
    setupAutocomplete('estadio-mandante', 'adversarios', 'clube');
    document.getElementById('form-estadios').addEventListener('submit', (e) => {
        e.preventDefault(); const fd = new FormData(e.target);
        const item = { id: state.editingId || Date.now(), nome: fd.get('nome'), estado: fd.get('estado'), pais: fd.get('pais'), mandante: fd.get('mandante'), foto: fd.get('foto') || 'https://via.placeholder.com/40' };
        if (state.editingId) { state.estadios[state.estadios.findIndex(i => i.id === state.editingId)] = item; state.editingId = null; }
        else state.estadios.push(item);
        saveData('estadios', [item]); renderTab('estadios');
    });
    handleSearch('estadios');
    hydrateCadastroMediaImages(document.getElementById('table-body-estadios'));
};

const renderCompeticoes = () => {
    tabContent.innerHTML = `
        <div class="card">
            <div class="card-title"><i class="fas fa-plus"></i> ${state.editingId ? 'Editar' : 'Cadastrar'} Competição</div>
            <form id="form-competicoes" autocomplete="off">
                <div class="form-grid">
                    <div class="form-group"><label>Campeonato *</label><input type="text" name="campeonato" required></div>
                    <div class="form-group"><label>Tipo *</label><select name="tipo" required><option value="">Selecione</option><option value="Regional">Regional</option><option value="Nacional">Nacional</option><option value="Internacional">Internacional</option></select></div>
                </div>
                <button type="submit" class="btn-primary">${state.editingId ? 'Atualizar' : 'Cadastrar'}</button>
            </form>
        </div>
        <div class="list-container">
            <div class="list-header"><h3>Competições (${state.competicoes.length})</h3><div class="search-container"><i class="fas fa-search"></i><input type="text" id="search-input" placeholder="Buscar..."></div></div>
            <table class="data-table"><thead><tr><th>Campeonato</th><th>Tipo</th><th>Ações</th></tr></thead><tbody id="table-body-competicoes">${renderTableRows('competicoes')}</tbody></table>
        </div>
    `;
    document.getElementById('form-competicoes').addEventListener('submit', (e) => {
        e.preventDefault(); const fd = new FormData(e.target);
        const item = { id: state.editingId || Date.now(), campeonato: fd.get('campeonato'), tipo: fd.get('tipo') };
        if (state.editingId) { state.competicoes[state.competicoes.findIndex(i => i.id === state.editingId)] = item; state.editingId = null; }
        else state.competicoes.push(item);
        saveData('competicoes', [item]); renderTab('competicoes');
    });
    handleSearch('competicoes');
};

const renderArbitros = () => {
    tabContent.innerHTML = `
        <div class="card">
            <div class="card-title">${WHISTLE_SVG} ${state.editingId ? 'Editar' : 'Cadastrar'} Árbitro</div>
            <form id="form-arbitros" autocomplete="off">
                <div class="form-grid">
                    <div class="form-group"><label>Nome *</label><input type="text" name="nome" required></div>
                    <div class="form-group"><label>País *</label><input type="text" name="federacao" value="Brasil" required></div>
                </div>
                <div class="form-group" style="margin-bottom:1.5rem;"><label>Foto (Cole)</label><div class="paste-area" id="paste-area-arbitro">Ctrl+V</div><input type="hidden" name="foto" id="foto-input-arbitro"></div>
                <button type="submit" class="btn-primary">${state.editingId ? 'Atualizar' : 'Cadastrar'}</button>
            </form>
        </div>
        <div class="list-container">
            <div class="list-header"><h3>Árbitros (${state.arbitros.length})</h3><div class="search-container"><i class="fas fa-search"></i><input type="text" id="search-input" placeholder="Buscar..."></div></div>
            <table class="data-table"><thead><tr><th>Foto</th><th>Nome</th><th>País</th><th>Ações</th></tr></thead><tbody id="table-body-arbitros">${renderTableRows('arbitros')}</tbody></table>
        </div>
    `;
    setupPasteHandler('paste-area-arbitro', 'foto-input-arbitro');
    document.getElementById('form-arbitros').addEventListener('submit', async (e) => {
        e.preventDefault(); const fd = new FormData(e.target);
        const novoNome = fd.get('nome');
        
        const isDuplicate = state.arbitros.some(a => 
            a.nome.toLowerCase() === novoNome.toLowerCase() && 
            a.id !== state.editingId
        );

        if (isDuplicate) {
            showToast('Já existe um árbitro cadastrado com este mesmo nome e data de nascimento.', 'error');
            return;
        }

        const editingId = state.editingId;
        const item = { id: editingId || Date.now(), nome: novoNome, federacao: fd.get('federacao'), foto: fd.get('foto') || 'https://via.placeholder.com/40' };
        try {
            await saveData('arbitros', [item]);
            if (editingId) {
                state.arbitros[state.arbitros.findIndex(i => i.id === editingId)] = item;
                state.editingId = null;
            } else {
                state.arbitros.push(item);
            }
            renderTab('arbitros');
            showToast('Árbitro salvo com sucesso!', 'success');
        } catch (_) {
            // saveData já informa o motivo e o formulário permanece preenchido.
        }
    });
    handleSearch('arbitros');
    hydrateCadastroMediaImages(document.getElementById('table-body-arbitros'));
};

const CADASTRO_JOGADORES_POSICOES = [
    'Goleiro',
    'Lateral-Direito',
    'Lateral-Esquerdo',
    'Zagueiro',
    'Volante',
    'Meia',
    'Atacante',
    'Técnico'
];

const escapeCadastroOption = (value) => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const normalizeCadastroText = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const getCadastroJogadoresPositions = (jogadores = state.jogadores, selectedPosicao = '') => {
    const standardNormalized = new Set(CADASTRO_JOGADORES_POSICOES.map(normalizeCadastroText));
    const extras = new Set();
    const extrasNormalized = new Set();
    (jogadores || []).forEach(j => {
        const pos = String(j?.posicao ?? '').trim();
        const norm = normalizeCadastroText(pos);
        if (pos && !standardNormalized.has(norm) && !extrasNormalized.has(norm)) {
            extras.add(pos);
            extrasNormalized.add(norm);
        }
    });
    const normalizedSelected = String(selectedPosicao ?? '').trim();
    const selectedNorm = normalizeCadastroText(normalizedSelected);
    if (normalizedSelected && !standardNormalized.has(selectedNorm) && !extrasNormalized.has(selectedNorm)) {
        extras.add(normalizedSelected);
    }
    return [...CADASTRO_JOGADORES_POSICOES, ...[...extras].sort((a, b) => a.localeCompare(b, 'pt-BR'))];
};

const buildCadastroSelectOptions = (values, selectedValue = '', emptyLabel = 'Todas') => {
    const normalizedSelected = String(selectedValue ?? '').trim();
    return `<option value="">${escapeCadastroOption(emptyLabel)}</option>` + values.map(value => {
        const safeValue = escapeCadastroOption(value);
        const selectedAttr = value === normalizedSelected ? ' selected' : '';
        return `<option value="${safeValue}"${selectedAttr}>${safeValue}</option>`;
    }).join('');
};

const hasActiveCadastroJogadoresFilters = (filters = state.cadastroJogadoresFilters) => Boolean(
    String(filters?.search ?? '').trim()
    || String(filters?.temporada ?? '').trim()
    || String(filters?.posicao ?? '').trim()
);

const formatCadastroJogadoresCount = (filteredCount, totalCount, hasActiveFilters) => (
    hasActiveFilters
        ? `Jogadores (${filteredCount} de ${totalCount})`
        : `Jogadores (${totalCount})`
);

const getFilteredCadastroRows = (tab, filter, extraFilters = null) => {
    const dataset = [...(state[tab] || [])];
    // Sort alphabetically by primary display field
    dataset.sort((a, b) => {
        const valA = (a.nome_guerra || a.nome_completo || a.nome || a.clube || a.campeonato || '').toLowerCase();
        const valB = (b.nome_guerra || b.nome_completo || b.nome || b.clube || b.campeonato || '').toLowerCase();
        return valA.localeCompare(valB);
    });

    if (tab === 'jogadores') {
        const activeFilters = state.cadastroJogadoresFilters || { search: '', temporada: '', posicao: '' };
        const searchQuery = String(filter !== undefined ? filter : activeFilters.search || '').trim();
        const searchTokens = normalizeCadastroText(searchQuery).split(' ').filter(Boolean);
        const temporadaFilter = String(extraFilters?.temporada ?? activeFilters.temporada ?? '').trim().toLowerCase();
        const posicaoFilterNorm = normalizeCadastroText(extraFilters?.posicao ?? activeFilters.posicao ?? '');

        return dataset.filter(item => {
            if (temporadaFilter && !String(item.temporada ?? '').trim().toLowerCase().includes(temporadaFilter)) return false;
            if (posicaoFilterNorm && normalizeCadastroText(item.posicao) !== posicaoFilterNorm) return false;
            if (!searchTokens.length) return true;
            const searchableText = normalizeCadastroText(
                Object.entries(item)
                    .filter(([key]) => key !== 'foto')
                    .map(([, value]) => value)
                    .join(' ')
            );
            return searchTokens.every(token => searchableText.includes(token));
        });
    }

    const normalizedTokens = normalizeCadastroText(filter ?? '').split(' ').filter(Boolean);
    if (!normalizedTokens.length) return dataset;
    return dataset.filter(item => {
        const text = normalizeCadastroText(
            Object.entries(item)
                .filter(([key]) => key !== 'foto' && key !== 'escudo')
                .map(([, value]) => value)
                .join(' ')
        );
        return normalizedTokens.every(token => text.includes(token));
    });
};

const refreshCadastroJogadoresFilterOptions = () => {
    const filters = state.cadastroJogadoresFilters || { search: '', temporada: '', posicao: '' };
    const posicaoSelect = document.getElementById('cad-filter-posicao');
    if (posicaoSelect) {
        const positions = getCadastroJogadoresPositions(state.jogadores, filters.posicao);
        posicaoSelect.innerHTML = buildCadastroSelectOptions(positions, filters.posicao, 'Todas');
        posicaoSelect.value = filters.posicao || '';
    }
};

const CADASTRO_AVATAR_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' fill='%232a2d34'/%3E%3Ccircle cx='32' cy='24' r='12' fill='%236c757d'/%3E%3Cpath d='M12 58c2-11 10-18 20-18s18 7 20 18' fill='%236c757d'/%3E%3C/svg%3E";
const CADASTRO_CLUB_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' fill='%232a2d34'/%3E%3Cpath d='M32 10l18 6v14c0 12-7.5 21-18 25-10.5-4-18-13-18-25V16l18-6z' fill='%236c757d'/%3E%3C/svg%3E";

const isCadastroMediaUsable = (src) => {
    if (!src) return false;
    const value = String(src).trim();
    return Boolean(value) && !value.includes('via.placeholder.com');
};

const getCadastroMediaFallback = (tab) => tab === 'adversarios'
    ? CADASTRO_CLUB_PLACEHOLDER
    : CADASTRO_AVATAR_PLACEHOLDER;

const peekCadastroMedia = (tab, item) => {
    const col = tab === 'adversarios' ? 'escudo' : 'foto';
    if (!item) return '';
    const syncTools = typeof window !== 'undefined' ? window.EstatleticoSync : null;
    if (syncTools?.mediaKey && typeof mediaValues !== 'undefined' && item.id != null) {
        const key = syncTools.mediaKey(tab, item.id);
        if (mediaValues.has(key)) return mediaValues.get(key) || '';
    }
    const desc = Object.getOwnPropertyDescriptor(item, col);
    if (desc && !desc.get && desc.value !== undefined) return desc.value || '';
    return '';
};

const renderCadastroMediaImg = (tab, item, cssClass) => {
    const fallback = getCadastroMediaFallback(tab);
    const cached = peekCadastroMedia(tab, item);
    const usable = isCadastroMediaUsable(cached);
    const src = usable ? cached : fallback;
    const pendingAttr = !usable && item?.id != null ? ' data-media-pending="true"' : '';
    const idAttr = item?.id != null ? ` data-media-table="${tab}" data-media-id="${item.id}"` : '';
    return `<img src="${src}" class="${cssClass}"${idAttr}${pendingAttr} loading="lazy" onerror="this.src='${fallback}'">`;
};

let cadastroMediaObserver = null;
const cadastroMediaQueue = [];
let cadastroMediaInFlight = 0;
const CADASTRO_MEDIA_CONCURRENCY = 6;

const loadCadastroMediaForElement = async (img) => {
    if (!img || !img.isConnected) return;
    if (typeof requestMedia !== 'function') return;
    const table = img.dataset?.mediaTable;
    const rawId = img.dataset?.mediaId;
    if (!table || !rawId) return;

    const syncTools = typeof window !== 'undefined' ? window.EstatleticoSync : null;
    if (!syncTools?.MEDIA_COLUMN?.[table]) return;

    const tryIds = [rawId];
    if (table === 'jogadores' && Array.isArray(state?.jogadores)) {
        const row = state.jogadores.find(j => String(j.id) === String(rawId));
        if (row) {
            const normFull = normalizeCadastroText(row.nome_completo);
            state.jogadores.forEach(other => {
                if (String(other.id) === String(rawId)) return;
                const sameGlobal = row.id_jogador && other.id_jogador && String(other.id_jogador) === String(row.id_jogador);
                const sameName = normFull && normalizeCadastroText(other.nome_completo) === normFull;
                if (sameGlobal || sameName) tryIds.push(other.id);
            });
        }
    }

    for (const candidateId of tryIds) {
        if (!img.isConnected) return;
        try {
            const loaded = await requestMedia(table, candidateId);
            if (isCadastroMediaUsable(loaded)) {
                if (img.isConnected) {
                    img.src = loaded;
                    img.removeAttribute('data-media-pending');
                }
                return;
            }
        } catch (_) {
            // Tenta próximo candidato se disponível
        }
    }
    if (img.isConnected) img.removeAttribute('data-media-pending');
};

const pumpCadastroMediaQueue = () => {
    while (cadastroMediaInFlight < CADASTRO_MEDIA_CONCURRENCY && cadastroMediaQueue.length > 0) {
        const img = cadastroMediaQueue.shift();
        if (!img || !img.isConnected || img.dataset?.mediaPending !== 'true') continue;
        cadastroMediaInFlight++;
        void loadCadastroMediaForElement(img).finally(() => {
            cadastroMediaInFlight = Math.max(0, cadastroMediaInFlight - 1);
            pumpCadastroMediaQueue();
        });
    }
};

const enqueueCadastroMediaImg = (img) => {
    if (!img || !img.isConnected || img.dataset?.mediaQueued === 'true') return;
    img.dataset.mediaQueued = 'true';
    cadastroMediaQueue.push(img);
    pumpCadastroMediaQueue();
};

const hydrateCadastroMediaImages = (container) => {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    if (typeof requestMedia !== 'function') return;
    const pendingImgs = Array.from(container.querySelectorAll('img[data-media-pending="true"]'));
    if (!pendingImgs.length) return;

    if (pendingImgs.length <= 30 || typeof IntersectionObserver === 'undefined') {
        pendingImgs.forEach(enqueueCadastroMediaImg);
        return;
    }

    if (!cadastroMediaObserver) {
        cadastroMediaObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const img = entry.target;
                cadastroMediaObserver.unobserve(img);
                enqueueCadastroMediaImg(img);
            });
        }, { rootMargin: '250px 0px' });
    }
    pendingImgs.forEach(img => cadastroMediaObserver.observe(img));
};

const updateCadastroJogadoresList = () => {
    const filters = state.cadastroJogadoresFilters || { search: '', temporada: '', posicao: '' };
    const filtered = getFilteredCadastroRows('jogadores', filters.search, filters);
    const tbody = document.getElementById('table-body-jogadores');
    if (tbody) {
        tbody.innerHTML = renderTableRows('jogadores', filters.search, filters, filtered);
        hydrateCadastroMediaImages(tbody);
    }
    const countEl = document.getElementById('cadastros-jogadores-count');
    if (countEl) {
        countEl.textContent = formatCadastroJogadoresCount(
            filtered.length,
            state.jogadores.length,
            hasActiveCadastroJogadoresFilters(filters)
        );
    }
    const clearBtn = document.getElementById('cad-jogadores-clear-filters');
    if (clearBtn) clearBtn.disabled = !hasActiveCadastroJogadoresFilters(filters);
};

const renderJogadores = () => {
    const filters = state.cadastroJogadoresFilters || { search: '', temporada: '', posicao: '' };
    const positions = getCadastroJogadoresPositions(state.jogadores, filters.posicao);
    const initialFiltered = getFilteredCadastroRows('jogadores', filters.search, filters);
    const hasActiveFilters = hasActiveCadastroJogadoresFilters(filters);

    tabContent.innerHTML = `
        <div class="card">
            <div class="card-title"><i class="fas fa-plus"></i> ${state.editingId ? 'Editar' : 'Cadastrar'} Jogador</div>
            <form id="form-jogadores" autocomplete="off">
                <div class="form-grid">
                    <div class="form-group"><label>Temporada *</label><div style="display:flex;gap:0.5rem;"><input type="text" name="temporada" id="input-temporada" value="${state.fixedSeason}" required><label style="font-size:0.7rem;"><input type="checkbox" id="fix-season" ${state.isSeasonFixed ? 'checked' : ''}> Fixar</label></div></div>
                    <div class="form-group"><label>Nome completo *</label><input type="text" name="nome_completo" id="input-nome-completo" required></div>
                    <div class="form-group"><label>Nome de guerra *</label><input type="text" name="nome_guerra" id="input-nome-guerra" required></div>
                </div>
                <div class="form-grid">
                    <div class="form-group"><label>Posição *</label><select name="posicao" id="input-posicao" required><option value="">Selecione</option><option value="Goleiro">Goleiro</option><option value="Lateral-Direito">Lateral-Direito</option><option value="Lateral-Esquerdo">Lateral-Esquerdo</option><option value="Zagueiro">Zagueiro</option><option value="Volante">Volante</option><option value="Meia">Meia</option><option value="Atacante">Atacante</option><option value="Técnico">Técnico</option></select></div>
                    <div class="form-group"><label>Nacionalidade *</label><input type="text" name="nacionalidade" id="input-nacionalidade" value="Brasil" required></div>
                    <div class="form-group"><label>Data de nascimento</label><input type="date" name="nascimento" id="input-nascimento"></div>
                </div>
                <div class="form-grid"><div class="form-group"><label>Número</label><input type="number" name="numero" id="input-numero"></div><div class="form-group"><label>Foto (Cole)</label><div class="paste-area" id="paste-area-jogador">Ctrl+V</div><input type="hidden" name="foto" id="foto-input-jogador"></div></div>
                <div class="form-group"><label>Observação</label><textarea name="observacao" id="input-observacao" rows="2"></textarea></div>
                <div class="form-group"><label class="checkbox-inline"><input type="checkbox" name="foraDoElenco" id="input-fora-do-elenco"> Fora do elenco atual</label></div>
                <button type="submit" class="btn-primary">${state.editingId ? 'Atualizar' : 'Cadastrar'}</button>
            </form>
        </div>
        <div class="list-container">
            <div class="list-header list-header-jogadores">
                <h3 id="cadastros-jogadores-count">${formatCadastroJogadoresCount(initialFiltered.length, state.jogadores.length, hasActiveFilters)}</h3>
                <div class="list-filters-bar">
                    <div class="list-filter-field">
                        <label for="cad-filter-temporada">Temporada</label>
                        <input type="text" id="cad-filter-temporada" inputmode="numeric" autocomplete="off" placeholder="Ex: 2026" aria-label="Filtrar jogadores por temporada" value="${escapeCadastroOption(filters.temporada)}">
                    </div>
                    <div class="list-filter-field">
                        <label for="cad-filter-posicao">Posição</label>
                        <select id="cad-filter-posicao" aria-label="Filtrar jogadores por posição">${buildCadastroSelectOptions(positions, filters.posicao, 'Todas')}</select>
                    </div>
                    <div class="search-container"><i class="fas fa-search"></i><input type="text" id="search-input" placeholder="Buscar..." value="${escapeCadastroOption(filters.search)}"></div>
                    <button type="button" class="btn-secondary list-filter-clear" id="cad-jogadores-clear-filters" ${hasActiveFilters ? '' : 'disabled'}><i class="fas fa-eraser"></i> Limpar</button>
                </div>
            </div>
            <table class="data-table"><thead><tr><th>Foto</th><th>Nome</th><th>Posição</th><th>Temporada</th><th>Idade</th><th>Ações</th></tr></thead><tbody id="table-body-jogadores">${renderTableRows('jogadores', filters.search, filters, initialFiltered)}</tbody></table>
        </div>
    `;
    setupPasteHandler('paste-area-jogador', 'foto-input-jogador');
    setupAutofillHandler();
    document.getElementById('fix-season').addEventListener('change', (e) => { state.isSeasonFixed = e.target.checked; state.fixedSeason = document.getElementById('input-temporada').value; localStorage.setItem('isSeasonFixed', state.isSeasonFixed); localStorage.setItem('fixedSeason', state.fixedSeason); });

    // Marca "Fora do elenco atual" automaticamente se a temporada for diferente do ano atual
    const atualizarCheckForaElenco = () => {
        if (state.editingId) return; // Não interfere ao editar
        const anoAtual = new Date().getFullYear().toString();
        const temporada = document.getElementById('input-temporada')?.value || '';
        const foraCheck = document.getElementById('input-fora-do-elenco');
        if (foraCheck) foraCheck.checked = temporada !== '' && temporada !== anoAtual;
    };
    document.getElementById('input-temporada')?.addEventListener('input', atualizarCheckForaElenco);
    document.getElementById('input-temporada')?.addEventListener('change', atualizarCheckForaElenco);
    // Aplica imediatamente ao carregar o form (para quando temporada Já vem preenchida)
    atualizarCheckForaElenco();

    document.getElementById('form-jogadores').addEventListener('submit', (e) => {
        e.preventDefault(); const fd = new FormData(e.target);
        if (state.isSeasonFixed) { state.fixedSeason = fd.get('temporada'); localStorage.setItem('fixedSeason', state.fixedSeason); }

        const novaTemporada = fd.get('temporada');
        const novoNomeCompleto = fd.get('nome_completo');
        const novoNascimento = fd.get('nascimento');

        const isDuplicate = state.jogadores.some(j => 
            j.temporada === novaTemporada &&
            j.nome_completo.toLowerCase() === novoNomeCompleto.toLowerCase() &&
            j.nascimento === novoNascimento &&
            j.id !== state.editingId
        );

        if (isDuplicate) {
            showToast('Já existe um jogador cadastrado com este mesmo nome e data de nascimento nesta temporada.', 'error');
            return;
        }

        const samePlayer = state.jogadores.find(j =>
            j.nome_completo?.trim().toLowerCase() === novoNomeCompleto?.trim().toLowerCase()
            && j.nascimento === novoNascimento
            && j.id !== state.editingId
        );
        const editingPlayer = state.jogadores.find(j => j.id === state.editingId);
        const playerRecordId = state.editingId || Date.now();
        const item = { id: playerRecordId, id_jogador: samePlayer?.id_jogador || editingPlayer?.id_jogador || playerRecordId, temporada: novaTemporada, nome_completo: novoNomeCompleto, nome_guerra: fd.get('nome_guerra'), posicao: fd.get('posicao'), nacionalidade: fd.get('nacionalidade'), nascimento: novoNascimento, numero: fd.get('numero'), foto: fd.get('foto') || 'https://via.placeholder.com/40', observacao: fd.get('observacao'), foraDoElenco: document.getElementById('input-fora-do-elenco').checked };
        if (state.editingId) { state.jogadores[state.jogadores.findIndex(i => i.id === state.editingId)] = item; state.editingId = null; }
        else state.jogadores.push(item);

        saveData('jogadores', [item]); renderTab('jogadores');
        // Deixa o formulário pronto para o próximo cadastro.
        document.getElementById('input-nome-completo')?.focus();
    });
    document.getElementById('cad-filter-temporada')?.addEventListener('input', (e) => {
        state.cadastroJogadoresFilters.temporada = e.target.value;
        scheduleInputRender('cadastro-temporada-jogadores', () => {
            updateCadastroJogadoresList();
        });
    });
    document.getElementById('cad-filter-posicao')?.addEventListener('change', (e) => {
        state.cadastroJogadoresFilters.posicao = e.target.value;
        updateCadastroJogadoresList();
    });
    document.getElementById('cad-jogadores-clear-filters')?.addEventListener('click', () => {
        state.cadastroJogadoresFilters = { search: '', temporada: '', posicao: '' };
        const temporadaInput = document.getElementById('cad-filter-temporada');
        const posicaoSelect = document.getElementById('cad-filter-posicao');
        const searchInput = document.getElementById('search-input');
        if (temporadaInput) temporadaInput.value = '';
        if (posicaoSelect) posicaoSelect.value = '';
        if (searchInput) searchInput.value = '';
        refreshCadastroJogadoresFilterOptions();
        updateCadastroJogadoresList();
    });
    handleSearch('jogadores');
    hydrateCadastroMediaImages(document.getElementById('table-body-jogadores'));
};

const renderTableRows = (tab, filter, extraFilters = null, preFilteredRows = null) => {
    const filtered = preFilteredRows || getFilteredCadastroRows(tab, filter, extraFilters);
    if (filtered.length === 0) return '<tr><td colspan="10" style="text-align:center;">Nenhum registro</td></tr>';
    return filtered.map(item => {
        let cells = '';
        if (tab === 'adversarios') cells = `<td>${renderCadastroMediaImg('adversarios', item, 'shield-img')}</td><td>${item.clube}</td><td>${item.estado}</td><td>${item.pais}</td>`;
        if (tab === 'estadios') cells = `<td>${renderCadastroMediaImg('estadios', item, 'photo-preview')}</td><td>${item.nome}</td><td>${item.estado}</td><td>${item.mandante || '-'}</td>`;
        if (tab === 'competicoes') cells = `<td>${item.campeonato}</td><td>${item.tipo}</td>`;
        if (tab === 'arbitros') cells = `<td>${renderCadastroMediaImg('arbitros', item, 'photo-preview')}</td><td>${item.nome}</td><td>${item.federacao}</td>`;
        if (tab === 'jogadores') {
            const ageYear = parseInt(item.temporada) || new Date().getFullYear();
            cells = `<td>${renderCadastroMediaImg('jogadores', item, 'photo-preview')}</td><td>${item.nome_guerra || item.nome_completo || '-'}</td><td>${item.posicao || '-'}</td><td>${item.temporada || '-'}</td><td>${calculateAgeAtEndOfYear(item.nascimento, ageYear)}</td>`;
        }
        const actions = isAdmin()
            ? `<button class="action-btn" onclick="prepareEdit('${tab}', ${item.id})"><i class="fas fa-edit"></i></button><button class="action-btn" onclick="deleteItem('${tab}', ${item.id})"><i class="fas fa-trash-alt delete"></i></button>`
            : '-';
        return `<tr>${cells}<td class="actions">${actions}</td></tr>`;
    }).join('');
};

// ELENCO FUNCTIONS
const renderElenco = () => {
    const grid = document.getElementById('elenco-grid-container');
    const playerDetail = document.getElementById('player-detail-container');
    playerDetail.classList.add('hidden');
    grid.classList.remove('hidden');

    const fTemp = document.getElementById('elenco-filter-temporada').value;
    const fNome = document.getElementById('elenco-filter-nome').value;
    const fPos = document.getElementById('elenco-filter-posicao').value;
    const fNac = document.getElementById('elenco-filter-nacionalidade').value;
    const fStatus = document.getElementById('elenco-filter-status').value;
    const fMin = document.getElementById('elenco-filter-idade-min').value;
    const fMax = document.getElementById('elenco-filter-idade-max').value;

    const posOrder = ["Goleiro", "Lateral-Direito", "Lateral-Esquerdo", "Zagueiro", "Volante", "Meia", "Atacante", "Técnico"];

    let filtered = state.jogadores.filter(j => {
        const age = calculateAgeAtEndOfYear(j.nascimento, parseInt(fTemp || 2026));
        return (!fTemp || j.temporada === fTemp) &&
               (!fNome || j.nome_guerra === fNome) &&
               (!fPos || j.posicao === fPos) &&
               (!fNac || j.nacionalidade === fNac) &&
               (!fStatus || (fStatus === 'no-elenco' ? !j.foraDoElenco : j.foraDoElenco)) &&
               (!fMin || (age !== 'N/I' && age >= parseInt(fMin))) &&
               (!fMax || (age !== 'N/I' && age <= parseInt(fMax)));
    });

    // Sort by position then name
    filtered.sort((a,b) => {
        const aIdx = posOrder.indexOf(a.posicao);
        const bIdx = posOrder.indexOf(b.posicao);
        if (aIdx !== bIdx) return aIdx - bIdx;
        return a.nome_guerra.localeCompare(b.nome_guerra);
    });

    // Repopulate filters
    populateFilter('elenco-filter-temporada', [...new Set(state.jogadores.map(j => j.temporada))]);
    populateFilter('elenco-filter-nome', [...new Set(state.jogadores.map(j => j.nome_guerra))]);
    populateFilter('elenco-filter-nacionalidade', [...new Set(state.jogadores.map(j => j.nacionalidade))]);

    const fallbackAvatar = 'https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp&f=y';
    const pendingPhotoIds = [];

    grid.innerHTML = filtered.length === 0 ? '<div style="grid-column:1/-1;text-align:center;padding:3rem;border-radius:8px;" class="detail-section-bg">Nenhum jogador encontrado para os filtros selecionados.</div>' : 
        filtered.map(j => {
            const rawPhoto = j.foto && j.foto.trim() !== '' ? j.foto : '';
            const hasUsablePhoto = isUsableMediaSrc(rawPhoto);
            const photoUrl = hasUsablePhoto ? rawPhoto : fallbackAvatar;
            if (!hasUsablePhoto && j.id != null) pendingPhotoIds.push(j.id);

            return `
                <div class="player-card ${j.foraDoElenco && (!fTemp || fTemp === '2026') ? 'grayscale' : ''}" onclick="showPlayerDetail(${j.id}, event)">
                    <img src="${photoUrl}" data-elenco-player-id="${j.id}" alt="${j.nome_guerra}" onerror="this.src='${fallbackAvatar}'">
                    <h3>${j.nome_guerra}</h3>
                    <div class="pos">${j.posicao}</div>
                    <div class="meta">
                        <span>${calculateAgeAtEndOfYear(j.nascimento, parseInt(fTemp || 2026)) || 'N/I'} anos</span>
                        <span class="number-badge">#${j.numero || '-'}</span>
                    </div>
                </div>
            `;
        }).join('');

    if (pendingPhotoIds.length && window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) {
        pendingPhotoIds.forEach(playerId => {
            void requestMedia('jogadores', playerId).then(loaded => {
                if (!isUsableMediaSrc(loaded)) return;
                const img = grid.querySelector(`img[data-elenco-player-id="${playerId}"]`);
                if (img && img.isConnected) img.src = loaded;
            }).catch(() => {});
        });
    }
};

const showPlayerDetail = (playerId, event) => {
    const card = event.currentTarget.closest('.player-card') || event.currentTarget;
    const existing = document.getElementById(`detail-player-${playerId}`);
    document.querySelectorAll('.detail-inline-container').forEach(d => d.remove());
    if (existing) return;

    const player = state.jogadores.find(j => j.id === playerId);
    const playerGlobalId = player?.id_jogador;
    const isTecnico = player.posicao === 'Técnico';
    const isGoalie = player.posicao === 'Goleiro';

    let statsBySeasonMap = {};
    let statsByTecnico = {};

    // Processamento otimizado: Um único laço pelos jogos
    state.jogos.forEach(jogo => {
        const s = jogo.temporada;
        if (!statsBySeasonMap[s]) {
            statsBySeasonMap[s] = { season: s, gamesCount: 0, goals: 0, gs: 0, wins: 0, draws: 0, losses: 0, yellow: 0, red: 0, titularCount: 0, subOutCount: 0, enteredCount: 0, cs: 0 };
        }
        const ss = statsBySeasonMap[s];

        if (isTecnico) {
            if (jogo.tecnicoGalo === player.nome_guerra) {
                ss.gamesCount++;
                const isCasa = jogo.casa === 'Atlético' || jogo.casa === 'Atlético-MG';
                const gm = parseInt(isCasa ? jogo.golsCasa : jogo.golsFora) || 0;
                const gc = parseInt(isCasa ? jogo.golsFora : jogo.golsCasa) || 0;
                ss.goals += gm; ss.gs += gc;
                if (jogo.vencedor === 'Atlético') ss.wins++;
                else if (jogo.vencedor === 'Empate') ss.draws++;
                else ss.losses++;
            }
        } else {
            const inLineup = jogo.lineupGalo?.find(l => getGamePlayerGlobalId(l) === String(playerGlobalId));
            if (inLineup) {
                ss.gamesCount++;
                ss.goals += parseInt(inLineup.golsCount || 0);
                ss.gs += parseInt(inLineup.gsCount || 0);
                if (inLineup.titular) ss.titularCount++;
                if (inLineup.substituido) ss.subOutCount++;
                if (!inLineup.titular) ss.enteredCount++;

                if (jogo.vencedor === 'Atlético') ss.wins++;
                else if (jogo.vencedor === 'Empate') ss.draws++;
                else ss.losses++;

                const cards = jogo.cartoesGalo?.filter(c => getGamePlayerGlobalId(c) === String(playerGlobalId));
                cards?.forEach(c => { ss.yellow += parseInt(c.amarelo || 0); ss.red += parseInt(c.red || 0); });

                if (isGoalie) {
                    const isCasa = jogo.casa === 'Atlético' || jogo.casa === 'Atlético-MG';
                    const advG = isCasa ? parseInt(jogo.golsFora) : parseInt(jogo.golsCasa);
                    if (advG === 0) ss.cs++;
                }

                const tec = jogo.tecnicoGalo || 'Desconhecido';
                if (!statsByTecnico[tec]) statsByTecnico[tec] = { nome: tec, jogos: 0, titular: 0, subOut: 0, entered: 0, goals: 0, gs: 0 };
                const st = statsByTecnico[tec];
                st.jogos++;
                st.goals += parseInt(inLineup.golsCount || 0);
                st.gs += parseInt(inLineup.gsCount || 0);
                if (inLineup.titular) st.titular++;
                if (inLineup.substituido) st.subOut++;
                if (!inLineup.titular) st.entered++;
            }
        }
    });

    const statsBySeason = Object.values(statsBySeasonMap)
        .filter(s => s.gamesCount > 0)
        .sort((a,b) => b.season - a.season)
        .map(s => ({
            ...s,
            aprov: ((s.wins * 3 + s.draws) / (s.gamesCount * 3) * 100).toFixed(1) + '%'
        }));

    const total = statsBySeason.reduce((acc, s) => {
        acc.gamesCount += s.gamesCount; acc.goals += s.goals; acc.gs += s.gs; acc.wins += s.wins; acc.draws += s.draws; acc.losses += s.losses; acc.yellow += s.yellow; acc.red += s.red;
        acc.titularCount += s.titularCount; acc.subOutCount += s.subOutCount; acc.enteredCount += s.enteredCount;
        acc.cs += (s.cs || 0);
        return acc;
    }, { gamesCount:0, goals:0, gs:0, wins:0, draws:0, losses:0, yellow:0, red:0, titularCount: 0, subOutCount: 0, enteredCount: 0, cs: 0 });
    total.aprov = total.gamesCount > 0 ? ((total.wins * 3 + total.draws) / (total.gamesCount * 3) * 100).toFixed(1) + '%' : "0%";

    const detail = document.createElement('div');
    detail.id = `detail-player-${playerId}`;
    detail.className = 'detail-inline-container';
    detail.style.gridColumn = '1/-1';
    
    let seasonTableHeaders = isTecnico 
        ? '<th>Temporada</th><th>Jogos</th><th>Vitórias</th><th>Empates</th><th>Derrotas</th><th>GM</th><th>GS</th><th>Aprov.</th>'
        : `<th>Temporada</th><th>Jogos</th><th>Titular</th><th>Subst.</th><th>Entrou</th><th>Gols</th>${isGoalie ? '<th>GS</th><th>CS</th>' : ''}<th>Vitórias</th><th>Empates</th><th>Derrotas</th><th>Aprov.</th><th>CA</th><th>CV</th>`;

    let seasonTableBody = statsBySeason.map(s => {
        if (isTecnico) {
            return `<tr><td>${s.season}</td><td>${s.gamesCount}</td><td><span class="win-text">${s.wins}</span></td><td><span class="draw-text">${s.draws}</span></td><td><span class="loss-text">${s.losses}</span></td><td>${s.goals}</td><td>${s.gs}</td><td><strong>${s.aprov}</strong></td></tr>`;
        } else {
            return `<tr><td>${s.season}</td><td>${s.gamesCount}</td><td style="color:#2980b9; font-weight:600;">${s.titularCount}</td><td style="color:#7f8c8d;">${s.subOutCount}</td><td style="color:#27ae60;">${s.enteredCount}</td><td>${s.goals}</td>${isGoalie ? `<td><strong>${s.gs}</strong></td><td style="color:#3498db; font-weight:bold;">${s.cs}</td>` : ''}<td><span class="win-text">${s.wins}</span></td><td><span class="draw-text">${s.draws}</span></td><td><span class="loss-text">${s.losses}</span></td><td>${s.aprov}</td><td>${s.yellow}</td><td>${s.red}</td></tr>`;
        }
    }).join('');

    let seasonTableFooter = isTecnico
        ? `<tr class="table-total-row"><td>TOTAL</td><td>${total.gamesCount}</td><td>${total.wins}</td><td>${total.draws}</td><td>${total.losses}</td><td>${total.goals}</td><td>${total.gs}</td><td>${total.aprov}</td></tr>`
        : `<tr class="table-total-row"><td>TOTAL</td><td>${total.gamesCount}</td><td>${total.titularCount}</td><td>${total.subOutCount}</td><td>${total.enteredCount}</td><td>${total.goals}</td>${isGoalie ? `<td><strong>${total.gs}</strong></td><td style="color:#3498db; font-weight:bold;">${total.cs}</td>` : ''}<td><span class="win-text">${total.wins}</span></td><td><span class="draw-text">${total.draws}</span></td><td><span class="loss-text">${total.losses}</span></td><td>${total.aprov}</td><td>${total.yellow}</td><td>${total.red}</td></tr>`;

    // Analytics by Coach for players
    let tecTableHtml = '';
    if (!isTecnico && Object.keys(statsByTecnico).length > 0) {
        const tecList = Object.values(statsByTecnico).sort((a,b) => b.jogos - a.jogos);
        
        // Explicitly answer user's "Top" questions
        const topTitular = [...tecList].sort((a,b) => b.titular - a.titular)[0];
        const topSub = [...tecList].sort((a,b) => b.subOut - a.subOut)[0];
        const topEntrou = [...tecList].sort((a,b) => b.entered - a.entered)[0];

        tecTableHtml = `
            <div style="margin-top: 2rem;">
                <h4 style="margin-bottom:1rem; color:var(--primary-color);">Estatísticas por Técnico</h4>
                
                <div class="detail-section-bg" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:1rem; margin-bottom:1.5rem;">
                    <div style="font-size:0.85rem;"><i class="fas fa-shield-halved" style="color:#333;"></i> <strong>Mais titular com:</strong><br>${topTitular.titular > 0 ? topTitular.nome : '-'} (${topTitular.titular}x)</div>
                    <div style="font-size:0.85rem;"><i class="fas fa-right-from-bracket" style="color:#e67e22;"></i> <strong>Mais substituído por:</strong><br>${topSub.subOut > 0 ? topSub.nome : '-'} (${topSub.subOut}x)</div>
                    <div style="font-size:0.85rem;"><i class="fas fa-right-to-bracket" style="color:#27ae60;"></i> <strong>Mais utilizado reserva:</strong><br>${topEntrou.entered > 0 ? topEntrou.nome : '-'} (${topEntrou.entered}x)</div>
                </div>

                <table class="stats-table" style="font-size:0.9rem;">
                    <thead>
                        <tr><th>Técnico</th><th>Jogos</th><th>Titular</th><th>Subst.</th><th>Entrou</th><th>Gols</th>${isGoalie ? '<th>GS</th>' : ''}</tr>
                    </thead>
                    <tbody>
                        ${tecList.map(t => `<tr><td><strong>${t.nome}</strong></td><td>${t.jogos}</td><td>${t.titular}</td><td>${t.subOut}</td><td>${t.entered}</td><td>${t.goals}</td>${isGoalie ? `<td>${t.gs}</td>` : ''}</tr>`).join('')}
                    </tbody>
                </table>
                ${renderTableLegend(['J', 'GS'])}
            </div>
        `;
    }

    detail.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
            <h3>Histórico: ${player.nome_guerra}</h3>
            <button class="btn-icon" onclick="this.closest('.detail-inline-container').remove()"><i class="fas fa-times"></i></button>
        </div>
        <table class="stats-table">
            <thead><tr>${seasonTableHeaders}</tr></thead>
            <tbody>${seasonTableBody}</tbody>
            <tfoot>${seasonTableFooter}</tfoot>
        </table>
        ${renderTableLegend(isTecnico ? ['J', 'GM', 'GS', 'Aprov'] : ['J', 'GS', 'CS', 'Aprov', 'CA', 'CV'])}
        ${tecTableHtml}
    `;
    card.after(detail);
};

// ARTILHEIROS FUNCTIONS
window.changeArtTab = (tab) => {
    state.artTab = tab;
    const section = document.getElementById('artilheiros-section');
    section.querySelectorAll('.tabs-container .tab-btn').forEach(btn => {
        if (btn.innerText.toLowerCase().includes(tab.replace('-', ' '))) btn.classList.add('active');
        else if (tab === 'geral' && btn.innerText.toLowerCase().includes('artilheiros')) btn.classList.add('active');
        else btn.classList.remove('active');
    });

    renderCurrentArtTab();
};

const renderCurrentArtTab = () => {
    updateArtilheirosFilters();
    const tab = state.artTab || 'geral';
    if (tab === 'geral') renderArtilheiros();
    else if (tab === 'six-plus') renderSixPlusTab();
    else {
        const goalMap = { 'dobletes': 2, 'hat-tricks': 3, 'poker-tricks': 4, 'manitas': 5 };
        renderMultiGolsTab(goalMap[tab]);
    }
};

const updateArtilheirosFilters = () => {
    if (state.isUpdating) return;

    const fTemp = document.getElementById('art-filter-temporada').value;
    const fJog = document.getElementById('art-filter-jogador').value;
    const fPos = document.getElementById('art-filter-posicao').value;
    const fAdv = document.getElementById('art-filter-adversario').value;
    const fEst = document.getElementById('art-filter-estadio').value;
    const fCamp = document.getElementById('art-filter-campeonato').value;
    const fTipo = document.getElementById('art-filter-tipo').value;
    const fNac = document.getElementById('art-filter-nacionalidade').value;

    const getFilteredData = (exclude) => state.jogos.filter(j => {
        const comp = state.competicoes.find(c => c.campeonato === j.campeonato);
        if (exclude !== 'temporada' && fTemp && j.temporada !== fTemp) return false;
        if (exclude !== 'adversario' && fAdv && j.casa !== fAdv && j.fora !== fAdv) return false;
        if (exclude !== 'estadio' && fEst && j.estadio !== fEst) return false;
        if (exclude !== 'campeonato' && fCamp && j.campeonato !== fCamp) return false;
        if (exclude !== 'tipo' && fTipo && comp?.tipo !== fTipo) return false;
        
        // Para filtros de Jogador, Posicao e Nacionalidade, verificamos se o jogo contém algum artilheiro que bata com o critério
        if (exclude !== 'jogador' || exclude !== 'posicao' || exclude !== 'nacionalidade') {
            const hasMatchingScorer = j.lineupGalo?.some(l => {
                const p = state.jogadores.find(ply => ply.nome_guerra === l.jogador);
                const matchesJog = exclude === 'jogador' || !fJog || l.jogador === fJog;
                const matchesPos = exclude === 'posicao' || !fPos || (p?.posicao === fPos || l.posicao === fPos);
                const matchesNac = exclude === 'nacionalidade' || !fNac || p?.nacionalidade === fNac;
                return parseInt(l.golsCount || 0) > 0 && matchesJog && matchesPos && matchesNac;
            });
            if (!hasMatchingScorer && (fJog || fPos || fNac)) return false;
        }

        return true;
    });

    const populate = (id, exclude, mapFn, sourceArr = null) => {
        const data = (sourceArr || getFilteredData(exclude)).map(mapFn).filter(Boolean);
        populateFilter(id, [...new Set(data)]);
    };

    populate('art-filter-temporada', 'temporada', j => j.temporada);
    populate('art-filter-campeonato', 'campeonato', j => j.campeonato);
    populate('art-filter-tipo', 'tipo', j => state.competicoes.find(c => c.campeonato === j.campeonato)?.tipo);
    populate('art-filter-adversario', 'adversario', j => (j.casa === 'Atlético' || j.casa === 'Atlético-MG') ? j.fora : j.casa);
    populate('art-filter-estadio', 'estadio', j => j.estadio);

    // Jogadores (Artilheiros)
    const scorers = [];
    getFilteredData('jogador').forEach(j => {
        j.lineupGalo?.forEach(l => {
            if (parseInt(l.golsCount || 0) > 0) {
                const p = state.jogadores.find(ply => ply.nome_guerra === l.jogador);
                const matchesPos = !fPos || (p?.posicao === fPos || l.posicao === fPos);
                const matchesNac = !fNac || p?.nacionalidade === fNac;
                if (matchesPos && matchesNac) scorers.push(l.jogador);
            }
        });
    });
    populateFilter('art-filter-jogador', [...new Set(scorers)]);

    // Nacionalidade
    const nacs = [];
    getFilteredData('nacionalidade').forEach(j => {
        j.lineupGalo?.forEach(l => {
            if (parseInt(l.golsCount || 0) > 0) {
                const p = state.jogadores.find(ply => ply.nome_guerra === l.jogador);
                if (p?.nacionalidade) nacs.push(p.nacionalidade);
            }
        });
    });
    populateFilter('art-filter-nacionalidade', [...new Set(nacs)]);
};


const renderArtilheiros = () => {
    const fTemp = document.getElementById('art-filter-temporada').value;
    const fJog = document.getElementById('art-filter-jogador').value;
    const fPos = document.getElementById('art-filter-posicao').value;
    const fAdv = document.getElementById('art-filter-adversario').value;
    const fEst = document.getElementById('art-filter-estadio').value;
    const fCamp = document.getElementById('art-filter-campeonato').value;
    const fTipo = document.getElementById('art-filter-tipo').value;
    const fNac = document.getElementById('art-filter-nacionalidade').value;

    const stats = {};
    state.jogos.forEach(jogo => {
        const comp = state.competicoes.find(c => c.campeonato === jogo.campeonato);
        const matchMatchesFilter = (!fTemp || jogo.temporada === fTemp) &&
                                   (!fAdv || jogo.casa === fAdv || jogo.fora === fAdv) &&
                                   (!fEst || jogo.estadio === fEst) &&
                                   (!fCamp || jogo.campeonato === fCamp) &&
                                   (!fTipo || comp?.tipo === fTipo);
        if (!matchMatchesFilter) return;

        jogo.lineupGalo?.forEach(l => {
            const idJogador = getGamePlayerGlobalId(l);
            if (!idJogador) return;
            if (!stats[idJogador]) {
                const player = getPlayerByGlobalId(idJogador, jogo.temporada);
                stats[idJogador] = { idJogador, nome: player?.nome_guerra || l.jogador || 'Jogador', goals: 0, games: 0, player };
            }
            stats[idJogador].games++;
            stats[idJogador].goals += parseInt(l.golsCount || 0);
        });
    });

    let artList = Object.values(stats);

    // Exibir somente jogadores com gols >= 1
    artList = artList.filter(a => a.goals >= 1);

    if (fJog) artList = artList.filter(a => a.nome === fJog);
    if (fPos) artList = artList.filter(a => a.player?.posicao === fPos);
    if (fNac) artList = artList.filter(a => a.player?.nacionalidade === fNac);

    artList.sort((a,b) => b.goals - a.goals || a.games - b.games);

    const data = artList.map(a => ({
        ...a,
        media: a.games > 0 ? (a.goals / a.games).toFixed(2) : '0.00'
    }));

    const sortedData = sortInternal(data, 'artilheiros-table');

    const content = document.getElementById('artilheiros-content');
    content.innerHTML = `
        <table class="data-table" id="artilheiros-table">
            <thead>
                <tr>
                    <th>Foto</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'nome', 'string')">Jogador <i class="fas fa-sort"></i></th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'games', 'number')">Jogos <i class="fas fa-sort"></i></th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'goals', 'number')">Gols <i class="fas fa-sort"></i></th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'media', 'number')">Média <i class="fas fa-sort"></i></th>
                </tr>
            </thead>
            <tbody>
                ${sortedData.length === 0 ? '<tr><td colspan="5" style="text-align:center;">Nenhum artilheiro encontrado.</td></tr>' : 
                    sortedData.map(a => `
                        <tr onclick="showArtilheiroDetail('${a.idJogador}', event)" style="cursor:pointer;" title="Clique para ver detalhes">
                            <td><img src="${isCadastroMediaUsable(a.player?.foto) ? a.player.foto : CADASTRO_AVATAR_PLACEHOLDER}"${a.player?.id != null ? ` data-media-table="jogadores" data-media-id="${a.player.id}"` : ''} class="mini-foto" style="width:30px; height:30px; border-radius:50%; object-fit:cover;" onerror="this.src='${CADASTRO_AVATAR_PLACEHOLDER}'"></td>
                            <td style="font-weight:bold;">${a.nome}</td>
                            <td>${a.games}</td>
                            <td style="color:var(--primary-color); font-weight:bold;">${a.goals}</td>
                            <td>${a.media}</td>
                        </tr>
                    `).join('')}
            </tbody>
        </table>
    `;
};

const showArtilheiroDetail = (idJogador, event) => {
    const row = event.currentTarget.closest('tr');
    const existing = document.getElementById(`art-detail-${idJogador}`);
    document.querySelectorAll('.art-detail-row').forEach(r => r.remove());
    if (existing) return;

    const playerName = getPlayerByGlobalId(idJogador)?.nome_guerra || 'Jogador';

    const campStats = {};
    const advStats = {};
    state.jogos.forEach(j => {
        const lp = j.lineupGalo?.find(p => getGamePlayerGlobalId(p) === String(idJogador));
        const hasPlayed = Boolean(lp);
        if (hasPlayed) {
            if (!campStats[j.campeonato]) campStats[j.campeonato] = { nome: j.campeonato, games: 0, goals: 0 };
            campStats[j.campeonato].games++;
        }
        if (lp && (parseInt(lp.golsCount) || 0) > 0) {
            const g = parseInt(lp.golsCount);
            if (!campStats[j.campeonato]) campStats[j.campeonato] = { nome: j.campeonato, games: 0, goals: 0 };
            campStats[j.campeonato].goals += g;
            const adv = (j.casa.includes('Atlético') || j.casa.includes('Atletico')) ? j.fora : j.casa;
            if (!advStats[adv]) advStats[adv] = { nome: adv, goals: 0 };
            advStats[adv].goals += g;
        }
    });

    const html = `
        <tr id="art-detail-${idJogador}" class="art-detail-row">
            <td colspan="5">
                <div class="detail-inline-container" style="display:block; margin:0; padding:1.5rem; background:rgba(0,0,0,0.02);">
                    <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                        <h4 style="margin:0;">Histórico de Gols: ${playerName}</h4>
                        <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <div class="form-grid" style="gap:2rem;">
                        <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none; padding:0;">
                            <div class="stats-section-title" style="font-size:0.85rem;">Por Campeonato</div>
                            <table class="stats-table">
                                <thead><tr><th>Campeonato</th><th>Jogos</th><th>Gols</th></tr></thead>
                                <tbody>${Object.values(campStats).sort((a,b)=>b.goals-a.goals).map(c => `<tr><td>${c.nome}</td><td>${c.games}</td><td><strong>${c.goals}</strong></td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                        <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none; padding:0;">
                            <div class="stats-section-title" style="font-size:0.85rem;">Contra Adversários</div>
                            <table class="stats-table">
                                <thead><tr><th>Adversário</th><th>Gols</th></tr></thead>
                                <tbody>${Object.values(advStats).sort((a,b)=>b.goals-a.goals).map(a => `<tr><td>${a.nome}</td><td><strong>${a.goals}</strong></td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', html);
};

const renderMultiGolsTab = (nGols) => {
    const fTemp = document.getElementById('art-filter-temporada').value;
    const fJog = document.getElementById('art-filter-jogador').value;
    const fPos = document.getElementById('art-filter-posicao').value;
    const fAdv = document.getElementById('art-filter-adversario').value;
    const fEst = document.getElementById('art-filter-estadio').value;
    const fCamp = document.getElementById('art-filter-campeonato').value;
    const fTipo = document.getElementById('art-filter-tipo').value;
    const fNac = document.getElementById('art-filter-nacionalidade').value;

    const stats = {};
    state.jogos.forEach(jogo => {
        const comp = state.competicoes.find(c => c.campeonato === jogo.campeonato);
        const matchMatchesFilter = (!fTemp || jogo.temporada === fTemp) &&
                                   (!fAdv || jogo.casa === fAdv || jogo.fora === fAdv) &&
                                   (!fEst || jogo.estadio === fEst) &&
                                   (!fCamp || jogo.campeonato === fCamp) &&
                                   (!fTipo || comp?.tipo === fTipo);
        if (!matchMatchesFilter) return;

        jogo.lineupGalo?.forEach(l => {
            const g = parseInt(l.golsCount || 0);
            const idJogador = getGamePlayerGlobalId(l);
            if (!idJogador) return;
            if (g === nGols) {
                if (!stats[idJogador]) {
                    const player = getPlayerByGlobalId(idJogador, jogo.temporada);
                    stats[idJogador] = { idJogador, nome: player?.nome_guerra || l.jogador || 'Jogador', count: 0, totalGames: 0, player };
                }
                stats[idJogador].count++;
            }
        });
        
        // Contar jogos totais para os jogadores que alcançaram a marca (dentro dos filtros aplicados)
        jogo.lineupGalo?.forEach(l => {
            const idJogador = getGamePlayerGlobalId(l);
            if (idJogador && stats[idJogador]) stats[idJogador].totalGames++;
        });
    });

    let list = Object.values(stats).filter(s => s.count > 0);

    if (fJog) list = list.filter(a => a.nome === fJog);
    if (fPos) list = list.filter(a => a.player?.posicao === fPos);
    if (fNac) list = list.filter(a => a.player?.nacionalidade === fNac);

    const sortedData = sortInternal(list, 'multigols-table');
    sortedData.sort((a,b) => b.count - a.count || b.totalGames - a.totalGames);


    const content = document.getElementById('artilheiros-content');
    content.innerHTML = `
        <table class="data-table" id="multigols-table">
            <thead>
                <tr>
                    <th>Foto</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'nome', 'string')">Jogador <i class="fas fa-sort"></i></th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'totalGames', 'number')">Jogos <i class="fas fa-sort"></i></th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'count', 'number')">Quantidade <i class="fas fa-sort"></i></th>
                </tr>
            </thead>
            <tbody>
                ${list.length === 0 ? `<tr><td colspan="4" style="text-align:center;">Nenhum registro de ${nGols} gols em um único jogo.</td></tr>` : 
                    list.map(s => `
                        <tr onclick="showMultiGolsGames('${s.idJogador}', ${nGols}, event)" style="cursor:pointer;" title="Clique para ver os jogos">
                            <td><img src="${s.player?.foto || 'https://via.placeholder.com/100'}" class="mini-foto" style="width:30px; height:30px; border-radius:50%; object-fit:cover;"></td>
                            <td style="font-weight:bold;">${s.nome}</td>
                            <td>${s.totalGames}</td>
                            <td style="color:var(--primary-color); font-weight:bold;">${s.count}</td>
                        </tr>
                    `).join('')}
            </tbody>
        </table>
    `;
};

const showMultiGolsGames = (idJogador, nGols, event) => {
    const row = event.currentTarget.closest('tr');
    const existing = document.getElementById(`multigols-detail-${idJogador}`);
    document.querySelectorAll('.multigols-detail-row').forEach(r => r.remove());
    if (existing) return;

    const games = state.jogos.filter(j => {
        const lp = j.lineupGalo?.find(p => getGamePlayerGlobalId(p) === String(idJogador));
        return lp && parseInt(lp.golsCount) === nGols;
    }).sort((a,b) => new Date(b.data) - new Date(a.data));

    const html = `
        <tr id="multigols-detail-${idJogador}" class="multigols-detail-row">
            <td colspan="4">
                <div class="detail-inline-container" style="display:block; margin:0; padding:1.5rem; background:rgba(0,0,0,0.02);">
                    <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                        <h4 style="margin:0;">Jogos com ${nGols} gols: ${getPlayerByGlobalId(idJogador)?.nome_guerra || 'Jogador'}</h4>
                        <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <table class="stats-table">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Campeonato</th>
                                <th>Casa</th>
                                <th>Placar</th>
                                <th>Fora</th>
                                <th>Estádio</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${games.map(j => `
                                <tr>
                                    <td>${j.data.split('-').reverse().join('/')}</td>
                                    <td>${j.campeonato}</td>
                                    <td style="text-align:right;">${j.casa}</td>
                                    <td style="text-align:center; font-weight:bold;">${j.golsCasa} x ${j.golsFora}</td>
                                    <td>${j.fora}</td>
                                    <td>${j.estadio || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', html);
};

const renderSixPlusTab = () => {
    const fTemp = document.getElementById('art-filter-temporada').value;
    const fJog = document.getElementById('art-filter-jogador').value;
    const fPos = document.getElementById('art-filter-posicao').value;
    const fAdv = document.getElementById('art-filter-adversario').value;
    const fEst = document.getElementById('art-filter-estadio').value;
    const fCamp = document.getElementById('art-filter-campeonato').value;
    const fTipo = document.getElementById('art-filter-tipo').value;
    const fNac = document.getElementById('art-filter-nacionalidade').value;

    const stats = {};
    state.jogos.forEach(jogo => {
        const comp = state.competicoes.find(c => c.campeonato === jogo.campeonato);
        const matchMatchesFilter = (!fTemp || jogo.temporada === fTemp) &&
                                   (!fAdv || jogo.casa === fAdv || jogo.fora === fAdv) &&
                                   (!fEst || jogo.estadio === fEst) &&
                                   (!fCamp || jogo.campeonato === fCamp) &&
                                   (!fTipo || comp?.tipo === fTipo);
        if (!matchMatchesFilter) return;

        jogo.lineupGalo?.forEach(l => {
            const g = parseInt(l.golsCount || 0);
            const idJogador = getGamePlayerGlobalId(l);
            if (!idJogador) return;
            if (g >= 6 && g <= 10) {
                if (!stats[idJogador]) {
                    const player = getPlayerByGlobalId(idJogador, jogo.temporada);
                    stats[idJogador] = { idJogador, nome: player?.nome_guerra || l.jogador || 'Jogador', total: 0, 6:0, 7:0, 8:0, 9:0, 10:0, player };
                }
                stats[idJogador][g]++;
                stats[idJogador].total++;
            }
        });
    });

    let list = Object.values(stats);

    if (fJog) list = list.filter(a => a.nome === fJog);
    if (fPos) list = list.filter(a => a.player?.posicao === fPos);
    if (fNac) list = list.filter(a => a.player?.nacionalidade === fNac);

    const sortedData = sortInternal(list, 'sixplus-table');
    sortedData.sort((a,b) => b.total - a.total);


    const content = document.getElementById('artilheiros-content');
    content.innerHTML = `
        <table class="data-table" id="sixplus-table">
            <thead>
                <tr>
                    <th>Foto</th>
                    <th>Jogador</th>
                    <th>6 Gols</th>
                    <th>7 Gols</th>
                    <th>8 Gols</th>
                    <th>9 Gols</th>
                    <th>10 Gols</th>
                </tr>
            </thead>
            <tbody>
                ${list.length === 0 ? '<tr><td colspan="7" style="text-align:center;">Nenhum registro de 6 ou mais gols em um único jogo.</td></tr>' : 
                    list.map(s => `
                        <tr onclick="showSixPlusGames('${s.idJogador}', event)" style="cursor:pointer;" title="Clique para ver os jogos">
                            <td><img src="${s.player?.foto || 'https://via.placeholder.com/100'}" class="mini-foto" style="width:30px; height:30px; border-radius:50%; object-fit:cover;"></td>
                            <td style="font-weight:bold;">${s.nome}</td>
                            <td>${s[6]}</td>
                            <td>${s[7]}</td>
                            <td>${s[8]}</td>
                            <td>${s[9]}</td>
                            <td>${s[10]}</td>
                        </tr>
                    `).join('')}

            </tbody>
        </table>
    `;
};const showSixPlusGames = (idJogador, event) => {
    const row = event.currentTarget.closest('tr');
    const existing = document.getElementById(`sixplus-detail-${idJogador}`);
    document.querySelectorAll('.sixplus-detail-row').forEach(r => r.remove());
    if (existing) return;

    const games = state.jogos.filter(j => {
        const lp = j.lineupGalo?.find(p => getGamePlayerGlobalId(p) === String(idJogador));
        const g = parseInt(lp?.golsCount || 0);
        return lp && g >= 6 && g <= 10;
    }).sort((a,b) => new Date(b.data) - new Date(a.data));

    const html = `
        <tr id="sixplus-detail-${idJogador}" class="sixplus-detail-row">
            <td colspan="7">
                <div class="detail-inline-container" style="display:block; margin:0; padding:1.5rem; background:rgba(0,0,0,0.02);">
                    <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                        <h4 style="margin:0;">Jogos com 6 ou mais gols: ${getPlayerByGlobalId(idJogador)?.nome_guerra || 'Jogador'}</h4>
                        <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <table class="stats-table">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Campeonato</th>
                                <th>Casa</th>
                                <th>Placar</th>
                                <th>Fora</th>
                                <th>Gols</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${games.map(j => {
                                const lp = j.lineupGalo.find(p => getGamePlayerGlobalId(p) === String(idJogador));
                                return `
                                    <tr>
                                        <td>${j.data.split('-').reverse().join('/')}</td>
                                        <td>${j.campeonato}</td>
                                        <td style="text-align:right;">${j.casa}</td>
                                        <td style="text-align:center; font-weight:bold;">${j.golsCasa} x ${j.golsFora}</td>
                                        <td>${j.fora}</td>
                                        <td style="font-weight:bold; color:var(--primary-color);">${lp.golsCount}</td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', html);
};


// CARTÕES FUNCTIONS
const aggregateRefereeCards = (games, season = '', filters = {}) => {
    const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const matches = (value, query) => !query || normalize(value).includes(normalize(query));
    const referees = new Map();
    games.forEach(game => {
        if (!game.arbitro || (season && game.temporada !== season)) return;
        if (filters.campeonato && game.campeonato !== filters.campeonato) return;
        if (!matches(game.arbitro, filters.arbitro)) return;
        const opponent = ['atletico', 'atletico-mg'].includes(normalize(game.casa)) ? game.fora : game.casa;
        if (!matches(opponent, filters.adversario)) return;
        (game.cartoesGalo || []).forEach(card => {
            if (filters.jogadorId && getGamePlayerGlobalId(card) !== String(filters.jogadorId)) return;
            if (!filters.jogadorId && !matches(card.jogador, filters.jogador)) return;
            const yellow = Math.max(0, parseInt(card.amarelo, 10) || 0);
            const red = Math.max(0, parseInt(card.red, 10) || 0);
            if (!yellow && !red) return;
            if (!referees.has(game.arbitro)) referees.set(game.arbitro, { nome: game.arbitro, yellow: 0, red: 0, players: new Map() });
            const referee = referees.get(game.arbitro);
            const idJogador = getGamePlayerGlobalId(card);
            const key = idJogador || `nome:${card.jogador}`;
            if (!referee.players.has(key)) referee.players.set(key, { idJogador, nome: card.jogador || 'Jogador não identificado', yellow: 0, red: 0, games: new Map() });
            const player = referee.players.get(key);
            player.yellow += yellow;
            player.red += red;
            if (!player.games.has(game)) player.games.set(game, { game, yellow: 0, red: 0 });
            player.games.get(game).yellow += yellow;
            player.games.get(game).red += red;
            referee.yellow += yellow;
            referee.red += red;
        });
    });
    return Array.from(referees.values(), referee => ({ ...referee, total: referee.yellow + referee.red,
        players: Array.from(referee.players.values(), player => ({ ...player, total: player.yellow + player.red, games: Array.from(player.games.values()).sort((a, b) => String(b.game.data || '').localeCompare(String(a.game.data || ''))) }))
            .sort((a, b) => b.total - a.total || b.yellow - a.yellow || a.nome.localeCompare(b.nome))
    })).sort((a, b) => b.total - a.total || b.yellow - a.yellow || a.nome.localeCompare(b.nome));
};

const cardText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

window.changeCartoesTab = tab => {
    state.cartoesTab = tab;
    document.querySelectorAll('#cartoes-tabs button').forEach(button => {
        button.classList.toggle('active', button.dataset.tab === tab);
        button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    });
    document.getElementById('cartoes-players-panel').classList.toggle('hidden', tab !== 'jogadores');
    document.getElementById('cartoes-referees-panel').classList.toggle('hidden', tab !== 'arbitros');
    ['cart-filter-time', 'cart-filter-posicao'].forEach(id => document.getElementById(id).closest('.form-group').classList.toggle('hidden', tab === 'arbitros'));
    document.querySelectorAll('.cart-referee-filter').forEach(group => group.classList.toggle('hidden', tab !== 'arbitros'));
    renderCartoes();
};

const getRefereeCardFilters = () => Object.fromEntries(['campeonato', 'adversario', 'arbitro', 'jogador'].map(key => [key, document.getElementById(`cart-ref-filter-${key}`)?.value || '']));

const setupRefereeCardFilters = () => {
    const games = state.jogos.filter(game => game.arbitro && (game.cartoesGalo || []).some(card => Number(card.amarelo) > 0 || Number(card.red) > 0));
    populateFilter('cart-filter-temporada', games.map(game => game.temporada));
    populateFilter('cart-ref-filter-campeonato', games.map(game => game.campeonato).filter(Boolean));
    const schedule = () => scheduleInputRender('cartoes', renderCartoes);
    const sources = [['adversario', 'adversarios', 'clube'], ['arbitro', 'arbitros', 'nome'], ['jogador', 'jogadores', 'nome_guerra']];
    sources.forEach(([key, source, field]) => {
        const input = document.getElementById(`cart-ref-filter-${key}`);
        setupAutocomplete(input.id, source, field, null, selected => {
            if (key === 'jogador') input.dataset.playerId = selected.id_jogador || '';
            schedule();
        }, false);
        if (!input.dataset.cardsBound) {
            input.dataset.cardsBound = 'true';
            input.addEventListener('input', () => { delete input.dataset.playerId; schedule(); });
        }
    });
    const competition = document.getElementById('cart-ref-filter-campeonato');
    if (!competition.dataset.cardsBound) {
        competition.dataset.cardsBound = 'true';
        competition.addEventListener('change', renderCartoes);
    }
};

const cardPhoto = (record, name) => record?.foto
    ? `<img src="${cardText(record.foto)}" alt="${cardText(name)}" class="mini-foto card-ranking-photo">`
    : '<span class="card-ranking-placeholder" aria-label="Sem foto"><i class="fas fa-user"></i></span>';

const renderRefereeCards = () => {
    const filters = getRefereeCardFilters();
    filters.jogadorId = document.getElementById('cart-ref-filter-jogador')?.dataset.playerId || '';
    const ranking = aggregateRefereeCards(state.jogos, document.getElementById('cart-filter-temporada').value, filters);
    const tbody = document.querySelector('#cartoes-referees-table tbody');
    tbody.innerHTML = ranking.length ? ranking.map((referee, index) => `<tr><td>${index + 1}</td><td>${cardPhoto(state.arbitros?.find(item => item.nome === referee.nome), referee.nome)}</td><td><button type="button" class="referee-name-button">${cardText(referee.nome)}</button></td><td class="card-yellow">${referee.yellow}</td><td class="card-red">${referee.red}</td><td><strong>${referee.total}</strong></td></tr>`).join('') : '<tr><td colspan="6">Nenhum registro de cartão encontrado.</td></tr>';
    tbody.querySelectorAll('.referee-name-button').forEach((button, index) => {
        const refereeRow = button.closest('tr');
        refereeRow.style.cursor = 'pointer';
        refereeRow.title = 'Clique para ver os jogadores que receberam cartões';
        refereeRow.addEventListener('click', () => {
        const row = button.closest('tr');
        const existing = row.nextElementSibling?.classList.contains('referee-card-detail');
        tbody.querySelectorAll('.referee-card-detail').forEach(detail => detail.remove());
        if (existing) { state.cardRefereeOpen = null; return; }
        const referee = ranking[index];
        state.cardRefereeOpen = referee.nome;
        const detail = document.createElement('tr');
        detail.className = 'referee-card-detail';
        detail.innerHTML = `<td colspan="6"><div class="tr-detail-container"><h3>Cartões do Atlético: ${cardText(referee.nome)}</h3><div class="table-responsive"><table class="stats-table referee-players-table"><thead><tr><th>Foto</th><th>Jogador</th><th><button type="button" data-sort="yellow">Amarelos ↕</button></th><th><button type="button" data-sort="red">Vermelhos ↕</button></th><th><button type="button" data-sort="total">Total ↕</button></th></tr></thead><tbody></tbody></table></div></div></td>`;
        const renderPlayers = key => {
            state.cardRefereeSort = key;
            const players = [...referee.players].sort((a, b) => b[key] - a[key] || b.total - a.total || a.nome.localeCompare(b.nome));
            detail.querySelector('tbody').innerHTML = players.map(player => {
                const registered = player.idJogador ? getPlayerByGlobalId(player.idJogador, document.getElementById('cart-filter-temporada').value) : null;
                return `<tr class="referee-card-player" tabindex="0" role="button" aria-expanded="false" title="Clique para ver os jogos em que recebeu cartões"><td>${cardPhoto(registered, player.nome)}</td><td>${cardText(registered?.nome_guerra || player.nome)}</td><td class="card-yellow">${player.yellow}</td><td class="card-red">${player.red}</td><td>${player.total}</td></tr>`;
            }).join('');
            const playerRows = detail.querySelectorAll('.referee-card-player');
            playerRows.forEach((playerRow, playerIndex) => {
                const player = players[playerIndex];
                const playerKey = `${referee.nome}:${player.idJogador || player.nome}`;
                const toggleGames = () => {
                    const opened = playerRow.nextElementSibling?.classList.contains('player-card-game-detail');
                    detail.querySelectorAll('.player-card-game-detail').forEach(item => item.remove());
                    playerRows.forEach(item => item.setAttribute('aria-expanded', 'false'));
                    if (opened) { state.cardPlayerOpen = null; return; }
                    state.cardPlayerOpen = playerKey;
                    const gamesRow = document.createElement('tr');
                    gamesRow.className = 'player-card-game-detail';
                    gamesRow.innerHTML = `<td colspan="5"><div class="tr-detail-container"><h4>Jogos com cartões: ${cardText(player.nome)}</h4><div class="table-responsive"><table class="stats-table player-card-games"><thead><tr><th>Data</th><th>Competição</th><th>Mandante</th><th>Gols casa</th><th>Gols fora</th><th>Visitante</th><th>Cartão amarelo</th><th>Cartão vermelho</th></tr></thead><tbody>${player.games.map(({ game, yellow, red }) => `<tr><td>${cardText(game.data ? game.data.split('-').reverse().join('/') : '-')}</td><td>${cardText(game.campeonato)}</td><td>${cardText(game.casa)}</td><td>${cardText(game.golsCasa ?? '-')}</td><td>${cardText(game.golsFora ?? '-')}</td><td>${cardText(game.fora)}</td><td class="card-yellow">${yellow}</td><td class="card-red">${red}</td></tr>`).join('')}</tbody></table></div></div></td>`;
                    playerRow.after(gamesRow);
                    playerRow.setAttribute('aria-expanded', 'true');
                };
                playerRow.addEventListener('click', toggleGames);
                playerRow.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleGames(); }
                });
                if (state.cardPlayerOpen === playerKey) toggleGames();
            });
        };
        detail.querySelectorAll('[data-sort]').forEach(sort => sort.addEventListener('click', () => renderPlayers(sort.dataset.sort)));
        row.after(detail);
        renderPlayers(state.cardRefereeSort || 'total');
        });
    });
    if (state.cardRefereeOpen) {
        const index = ranking.findIndex(referee => referee.nome === state.cardRefereeOpen);
        if (index >= 0) tbody.querySelectorAll('.referee-name-button')[index].click();
        else state.cardRefereeOpen = null;
    }
};

const renderCartoes = () => {
    updateCartoesFilters();
    const detail = document.getElementById('cartoes-detail-container');
    if (detail) detail.classList.add('hidden');

    if (state.cartoesTab === 'arbitros') {
        renderRefereeCards();
        return;
    }

    const fTemp = document.getElementById('cart-filter-temporada').value;
    const fTime = document.getElementById('cart-filter-time').value; // 'Atlético' ou 'Adversário'
    const fPos = document.getElementById('cart-filter-posicao').value;

    const stats = {};
    state.jogos.forEach(jogo => {
        if (fTemp && jogo.temporada !== fTemp) return;
        
        const list = fTime === 'Atlético' ? (jogo.cartoesGalo || []) : (jogo.cartoesAdv || []);
        list.forEach(c => {
            const name = c.jogador || 'Adversário';
            const idJogador = fTime === 'Atlético' ? getGamePlayerGlobalId(c) : null;
            const statsKey = idJogador || `adversario:${c.adversarioId || ''}:${name}`;
            const player = idJogador ? getPlayerByGlobalId(idJogador, jogo.temporada) : null;
            if (fPos && (player?.posicao || c.posicao) !== fPos) return;

            if (!stats[statsKey]) stats[statsKey] = { idJogador, nome: player?.nome_guerra || name, yellow: 0, red: 0, games: new Set(), player };
            stats[statsKey].yellow += parseInt(c.amarelo || 0);
            stats[statsKey].red += parseInt(c.red || 0);
            stats[statsKey].games.add(jogo.id);
            if (!stats[statsKey].posicao) stats[statsKey].posicao = player?.posicao || c.posicao || '-';
        });
    });

    let cardList = Object.values(stats).map(s => ({ ...s, total: s.yellow + s.red, gamesCount: s.games.size }));

    const tbody = document.querySelector('#cartoes-table tbody');
    if (!tbody) return;

    const data = cardList.map(c => ({
        ...c,
        total: c.yellow + c.red
    }));

    const sortedData = sortInternal(data, 'cartoes-table');

    tbody.innerHTML = sortedData.length === 0 ? '<tr><td colspan="5" style="text-align:center;">Nenhum registro de cartão encontrado.</td></tr>' : 
        sortedData.map((c, idx) => `
            <tr onclick="toggleCartoesDetail('${c.idJogador || ''}', '${c.nome.replace(/'/g, "\\'")}', this)" style="cursor:pointer;" title="Clique para ver detalhes" data-player-id="${c.idJogador || ''}">
                <td><img src="${isCadastroMediaUsable(c.player?.foto) ? c.player.foto : CADASTRO_AVATAR_PLACEHOLDER}"${c.player?.id != null ? ` data-media-table="jogadores" data-media-id="${c.player.id}"` : ''} class="mini-foto" style="width:30px; height:30px; border-radius:50%; object-fit:cover;" onerror="this.src='${CADASTRO_AVATAR_PLACEHOLDER}'"></td>
                <td style="font-weight:bold;">${c.nome}</td>
                <td style="color:#f39c12; font-weight:bold;">${c.yellow}</td>
                <td style="color:#e74c3c; font-weight:bold;">${c.red}</td>
                <td><strong>${c.total}</strong></td>
            </tr>
        `).join('');
};

const updateCartoesFilters = () => {
    if (state.isUpdating) return;
    if (state.cartoesTab === 'arbitros' && document.getElementById('cart-ref-filter-campeonato')) {
        setupRefereeCardFilters();
        return;
    }
    const fTemp = document.getElementById('cart-filter-temporada').value;
    const fTime = document.getElementById('cart-filter-time').value;
    const fPos = document.getElementById('cart-filter-posicao').value;

    const getFilteredData = (exclude) => state.jogos.filter(j => {
        if (exclude !== 'temporada' && fTemp && j.temporada !== fTemp) return false;
        if (state.cartoesTab === 'arbitros') return Boolean(j.arbitro) && (j.cartoesGalo || []).some(c => Number(c.amarelo) > 0 || Number(c.red) > 0);
        
        // Verifica se há cartões para o time/posição selecionada neste jogo
        const list = fTime === 'Atlético' ? (j.cartoesGalo || []) : (j.cartoesAdv || []);
        const hasMatch = list.some(c => {
            const p = fTime === 'Atlético' ? getPlayerByGlobalId(getGamePlayerGlobalId(c), j.temporada) : null;
            return !fPos || (p?.posicao === fPos || c.posicao === fPos);
        });
        return hasMatch;
    });

    populateFilter('cart-filter-temporada', [...new Set(getFilteredData('temporada').map(j => j.temporada))]);
};

const toggleCartoesDetail = (idJogador, playerName, row) => {
    const nextRow = row.nextElementSibling;
    const isDetailOpen = nextRow && nextRow.classList.contains('detail-row');
    
    // Fecha outros detalhes abertos na tabela
    row.parentElement.querySelectorAll('.detail-row').forEach(r => r.remove());
    
    if (isDetailOpen) return; // Se Já estava aberto para este jogador, apenas fecha

    const byCamp = {}, byAdv = {}, byArb = {};
    state.jogos.forEach(j => {
        const cGalo = idJogador ? (j.cartoesGalo || []).find(c => getGamePlayerGlobalId(c) === String(idJogador)) : null;
        const cAdv = idJogador ? null : (j.cartoesAdv || []).find(c => c.jogador === playerName);
        const cardObj = cGalo || cAdv;
        if (!cardObj) return;

        const y = parseInt(cardObj.amarelo || 0), r = parseInt(cardObj.red || 0), t = y + r;
        if (!byCamp[j.campeonato]) byCamp[j.campeonato] = { nome: j.campeonato, y:0, r:0, t:0 };
        byCamp[j.campeonato].y += y; byCamp[j.campeonato].r += r; byCamp[j.campeonato].t += t;
        
        const opp = j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? j.fora : j.casa;
        if (!byAdv[opp]) byAdv[opp] = { nome: opp, y:0, r:0, t:0 };
        byAdv[opp].y += y; byAdv[opp].r += r; byAdv[opp].t += t;

        if (j.arbitro) {
            if (!byArb[j.arbitro]) byArb[j.arbitro] = { nome: j.arbitro, y:0, r:0, t:0 };
            byArb[j.arbitro].y += y; byArb[j.arbitro].r += r; byArb[j.arbitro].t += t;
        }
    });

    const detailHtml = `
        <tr class="detail-row">
            <td colspan="5" style="padding: 1.5rem;" class="table-total-row">
                <div class="detail-inline-container" style="display:block; margin:0; border:none; box-shadow:none; background:transparent;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:1rem; align-items:center;">
                        <h3 style="margin:0; font-size:1.1rem; color:var(--primary-color);">Detalhamento de Cartões: ${playerName}</h3>
                        <button class="btn-icon" onclick="this.closest('.detail-row').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <div class="form-grid" style="gap:1rem; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));">
                        <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none;">
                            <div class="stats-section-title" style="font-size:0.85rem; padding:0.5rem 1rem;">Por Campeonato</div>
                            <table class="stats-table" style="font-size:0.85rem;">
                                <thead><tr><th>Campeonato</th><th class="col-mini">CA</th><th class="col-mini">CV</th><th class="col-mini">Total</th></tr></thead>
                                <tbody>${Object.values(byCamp).sort((a,b)=>b.t-a.t).map(x => `<tr><td>${x.nome}</td><td style="color:#f39c12; font-weight:bold;">${x.y}</td><td style="color:#e74c3c; font-weight:bold;">${x.r}</td><td><strong>${x.t}</strong></td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                        <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none;">
                            <div class="stats-section-title" style="font-size:0.85rem; padding:0.5rem 1rem;">Por Adversário</div>
                            <table class="stats-table" style="font-size:0.85rem;">
                                <thead><tr><th>Adversário</th><th class="col-mini">CA</th><th class="col-mini">CV</th><th class="col-mini">Total</th></tr></thead>
                                <tbody>${Object.values(byAdv).sort((a,b)=>b.t-a.t).map(x => `<tr><td>${x.nome}</td><td style="color:#f39c12; font-weight:bold;">${x.y}</td><td style="color:#e74c3c; font-weight:bold;">${x.r}</td><td><strong>${x.t}</strong></td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                        <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none;">
                            <div class="stats-section-title" style="font-size:0.85rem; padding:0.5rem 1rem;">Por Árbitro</div>
                            <table class="stats-table" style="font-size:0.85rem;">
                                <thead><tr><th>Árbitro</th><th class="col-mini">CA</th><th class="col-mini">CV</th><th class="col-mini">Total</th></tr></thead>
                                <tbody>${Object.values(byArb).sort((a,b)=>b.t-a.t).map(x => `<tr><td>${x.nome}</td><td style="color:#f39c12; font-weight:bold;">${x.y}</td><td style="color:#e74c3c; font-weight:bold;">${x.r}</td><td><strong>${x.t}</strong></td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', detailHtml);
    row.nextElementSibling.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

// ARBITRAGEM FUNCTIONS
window.changeArbTab = (tab) => {
    state.arbTab = tab;
    
    // Update Tab Buttons UI
    const ids = ['arbitro', 'assistente', 'var'];
    ids.forEach(id => {
        const btn = document.getElementById(`btn-arb-tab-${id}`);
        if (btn) {
            if (id === tab) btn.classList.add('active');
            else btn.classList.remove('active');
        }
    });

    renderArbitragem();
};

const updateArbitragemFilters = () => {
    if (state.isUpdating) return;
    const fTemp = document.getElementById('arb-filter-temporada').value;
    const fNac = document.getElementById('arb-filter-nacionalidade').value;
    const fArb = document.getElementById('arb-filter-arbitro').value;
    const fAdv = document.getElementById('arb-filter-adversario').value;
    const fEst = document.getElementById('arb-filter-estadio').value;
    const fCamp = document.getElementById('arb-filter-campeonato').value;
    const fTipo = document.getElementById('arb-filter-tipo').value;
    const fAnoDe = document.getElementById('arb-filter-ano-de').value;
    const fAnoAte = document.getElementById('arb-filter-ano-ate').value;

    const competitionTypes = new Map(state.competicoes.map(comp => [comp.campeonato, comp.tipo]));
    const refereeFederations = new Map(state.arbitros.map(arb => [arb.nome, arb.federacao]));
    const getFilteredJogosArb = (exclude) => state.jogos.filter(j => {
        if (exclude !== 'temporada' && fTemp && j.temporada !== fTemp) return false;
        if (exclude !== 'adversario' && fAdv && (j.casa !== fAdv && j.fora !== fAdv)) return false;
        if (exclude !== 'estadio' && fEst && j.estadio !== fEst) return false;
        if (exclude !== 'campeonato' && fCamp && j.campeonato !== fCamp) return false;
        if (exclude !== 'tipo' && fTipo && competitionTypes.get(j.campeonato) !== fTipo) return false;
        
        const year = parseInt(j.data.substring(0,4));
        if (exclude !== 'ano-de' && fAnoDe && year < parseInt(fAnoDe)) return false;
        if (exclude !== 'ano-ate' && fAnoAte && year > parseInt(fAnoAte)) return false;
        
        if (exclude !== 'nacionalidade' && fNac) {
             if (refereeFederations.get(j.arbitro) !== fNac) return false;
        }

        if (exclude !== 'arbitro' && fArb) {
            if (state.arbTab === 'arbitro' && j.arbitro !== fArb) return false;
            if (state.arbTab === 'assistente' && j.assistente1 !== fArb && j.assistente2 !== fArb) return false;
            if (state.arbTab === 'var' && j.varArbitro !== fArb) return false;
        }

        return true;
    });

    populateFilter('arb-filter-temporada', [...new Set(getFilteredJogosArb('temporada').map(j => j.temporada))]);
    populateFilter('arb-filter-campeonato', [...new Set(getFilteredJogosArb('campeonato').map(j => j.campeonato))]);
    populateFilter('arb-filter-nacionalidade', [...new Set(state.arbitros.filter(a => a.nome !== 'Sem VAR' && a.federacao).map(a => a.federacao))]);
    
    const allYears = [...new Set(getFilteredJogosArb().map(j => j.data.substring(0,4)))].sort((a,b) => b-a);
    populateFilter('arb-filter-ano-de', allYears);
    populateFilter('arb-filter-ano-ate', allYears);
    
    const valuesForFilter = (id, exclude) => {
        const values = new Set();
        getFilteredJogosArb(exclude).forEach(j => {
            if (id === 'arb-filter-arbitro') {
                if (state.arbTab === 'arbitro' && j.arbitro) values.add(j.arbitro);
                if (state.arbTab === 'assistente') {
                    if (j.assistente1) values.add(j.assistente1);
                    if (j.assistente2) values.add(j.assistente2);
                }
                if (state.arbTab === 'var' && j.varArbitro) values.add(j.varArbitro);
            } else if (id === 'arb-filter-adversario') {
                if (j.casa) values.add(j.casa);
                if (j.fora) values.add(j.fora);
            } else if (id === 'arb-filter-estadio' && j.estadio) {
                values.add(j.estadio);
            }
        });
        return values;
    };
    const validArbitros = valuesForFilter('arb-filter-arbitro', 'arbitro');
    const validAdversarios = valuesForFilter('arb-filter-adversario', 'adversario');
    const validEstadios = valuesForFilter('arb-filter-estadio', 'estadio');
    const arbFilterFn = (field, validValues) => (item) => validValues.has(item[field]);

    const scheduleArbitragemRender = () => scheduleInputRender('arbitragem', renderArbitragem);
    setupAutocomplete('arb-filter-arbitro', 'arbitros', 'nome', arbFilterFn('nome', validArbitros), scheduleArbitragemRender, false);
    setupAutocomplete('arb-filter-adversario', 'adversarios', 'clube', arbFilterFn('clube', validAdversarios), scheduleArbitragemRender, false);
    setupAutocomplete('arb-filter-estadio', 'estadios', 'nome', arbFilterFn('nome', validEstadios), scheduleArbitragemRender, false);
};

const renderArbitragem = () => {
    updateArbitragemFilters();
    const tbody = document.getElementById('table-body-arbitragem');
    if (!tbody) return;

    const fTemp = document.getElementById('arb-filter-temporada').value;
    const fNac = document.getElementById('arb-filter-nacionalidade').value;
    const fArb = document.getElementById('arb-filter-arbitro').value;
    const fAdv = document.getElementById('arb-filter-adversario').value;
    const fEst = document.getElementById('arb-filter-estadio').value;
    const fCamp = document.getElementById('arb-filter-campeonato').value;
    const fTipo = document.getElementById('arb-filter-tipo').value;
    const fAnoDe = document.getElementById('arb-filter-ano-de').value;
    const fAnoAte = document.getElementById('arb-filter-ano-ate').value;

    const competitionTypes = new Map(state.competicoes.map(comp => [comp.campeonato, comp.tipo]));
    const filteredGames = state.jogos.filter(j => {
        if (fTemp && j.temporada !== fTemp) return false;
        if (fAdv && j.casa !== fAdv && j.fora !== fAdv) return false;
        if (fEst && j.estadio !== fEst) return false;
        if (fCamp && j.campeonato !== fCamp) return false;
        if (fTipo && competitionTypes.get(j.campeonato) !== fTipo) return false;
        const year = parseInt(j.data.substring(0, 4));
        if (fAnoDe && year < parseInt(fAnoDe)) return false;
        if (fAnoAte && year > parseInt(fAnoAte)) return false;
        return true;
    });
    const gamesByReferee = new Map();
    const addGame = (name, game) => {
        if (!name) return;
        if (!gamesByReferee.has(name)) gamesByReferee.set(name, []);
        gamesByReferee.get(name).push(game);
    };
    filteredGames.forEach(game => {
        if (state.arbTab === 'arbitro') addGame(game.arbitro, game);
        else if (state.arbTab === 'assistente') {
            new Set([game.assistente1, game.assistente2].filter(Boolean)).forEach(name => addGame(name, game));
        } else if (state.arbTab === 'var') addGame(game.varArbitro, game);
    });

    const statsArr = state.arbitros.filter(a => a.nome && a.nome !== 'Sem VAR').map(arb => {
        if (fNac && arb.federacao !== fNac) return null;
        const arbGames = gamesByReferee.get(arb.nome) || [];

        if (arbGames.length === 0 && fArb && fArb !== arb.nome) return null;
        if (fArb && !normalizeString(arb.nome).includes(normalizeString(fArb))) return null;
        if (arbGames.length === 0 && !fArb) return null;

        const res = {
            foto: arb.foto,
            nome: arb.nome,
            jogos: arbGames.length,
            vitorias: 0,
            derrotas: 0,
            amarelosAtl: 0, vermelhosAtl: 0,
            amarelosAdv: 0, vermelhosAdv: 0
        };

        arbGames.forEach(j => {
            const isCasa = j.casa === 'Atlético';
            const gGalo = parseInt(isCasa ? j.golsCasa : j.golsFora);
            const gAdv = parseInt(isCasa ? j.golsFora : j.golsCasa);
            if (gGalo > gAdv) res.vitorias++;
            else if (gGalo < gAdv) res.derrotas++;

            (j.cartoesGalo || []).forEach(c => { res.amarelosAtl += parseInt(c.amarelo || 0); res.vermelhosAtl += parseInt(c.red || 0); });
            (j.cartoesAdv || []).forEach(c => { res.amarelosAdv += parseInt(c.amarelo || 0); res.vermelhosAdv += parseInt(c.red || 0); });
        });

        res.medAmarAtl = res.jogos > 0 ? (res.amarelosAtl / res.jogos) : 0;
        res.medVermAtl = res.jogos > 0 ? (res.vermelhosAtl / res.jogos) : 0;
        res.medAmarAdv = res.jogos > 0 ? (res.amarelosAdv / res.jogos) : 0;
        res.medVermAdv = res.jogos > 0 ? (res.vermelhosAdv / res.jogos) : 0;
        
        res.totalAmar = res.amarelosAtl + res.amarelosAdv;
        res.totalVerm = res.vermelhosAtl + res.vermelhosAdv;
        res.medAmarTotal = res.jogos > 0 ? (res.totalAmar / res.jogos) : 0;
        res.medVermTotal = res.jogos > 0 ? (res.totalVerm / res.jogos) : 0;

        return res;
    }).filter(x => x !== null);

    // Bind new filters
    const nacFilter = document.getElementById('arb-filter-nacionalidade');
    if (nacFilter && !nacFilter.dataset.bound) {
        ['arb-filter-temporada', 'arb-filter-nacionalidade', 'arb-filter-campeonato', 'arb-filter-tipo', 'arb-filter-ano-de', 'arb-filter-ano-ate'].forEach(id => {
            document.getElementById(id).addEventListener('change', () => scheduleInputRender('arbitragem', renderArbitragem));
        });
        ['arb-filter-arbitro', 'arb-filter-adversario', 'arb-filter-estadio'].forEach(id => {
            document.getElementById(id).addEventListener('input', () => scheduleInputRender('arbitragem', renderArbitragem));
        });
        nacFilter.dataset.bound = 'true';
    }

    // Ordenação Dinâmica
    let sortedStats = statsArr;
    if (state.sortConfig.tableId === 'arbitragem-table') {
        sortedStats = sortInternal(statsArr, 'arbitragem-table');
    } else {
        // Default Sort: Jogos Descending
        sortedStats.sort((a, b) => b.jogos - a.jogos);
    }

    const roleLabel = state.arbTab === 'arbitro' ? 'Árbitro' : (state.arbTab === 'assistente' ? 'Assistente' : 'VAR');

    tbody.innerHTML = sortedStats.length === 0 ? `<tr><td colspan="18" style="text-align:center;">Nenhum ${roleLabel.toLowerCase()} encontrado com estes filtros</td></tr>` : 
        sortedStats.map(s => `
            <tr onclick="showArbitragemJogos('${s.nome}', event)" style="cursor:pointer;" title="Clique para ver os jogos de ${s.nome} como ${roleLabel}">
                <td><img src="${s.foto}" class="mini-foto" style="width:30px;height:30px;object-fit:cover;border-radius:50%;"></td>
                <td><strong>${s.nome}</strong></td>
                <td>${s.jogos}</td>
                <td style="color:#27ae60; font-weight:bold;">${s.vitorias}</td>
                <td style="color:#e74c3c; font-weight:bold;">${s.derrotas}</td>
                                <td style="background:rgba(243, 156, 18, 0.1); font-weight:bold;">${s.amarelosAtl}</td>
                                <td style="background:rgba(231, 76, 60, 0.1); font-weight:bold;">${s.vermelhosAtl}</td>
                                <td>${Math.round(s.medAmarAtl)}</td>
                                <td>${Math.round(s.medVermAtl)}</td>
                                <td style="background:rgba(243, 156, 18, 0.1); font-weight:bold;">${s.amarelosAdv}</td>
                                <td style="background:rgba(231, 76, 60, 0.1); font-weight:bold;">${s.vermelhosAdv}</td>
                                <td>${Math.round(s.medAmarAdv)}</td>
                                <td>${Math.round(s.medVermAdv)}</td>
                                <td style="font-weight:bold; color:var(--primary-color);">${s.totalAmar}</td>
                                <td style="font-weight:bold; color:#e74c3c;">${s.totalVerm}</td>
                                <td>${Math.round(s.medAmarTotal)}</td>
                                <td>${Math.round(s.medVermTotal)}</td>
                            </tr>
                        `).join('');
};

window.showArbitragemJogos = (arbNome, event) => {
    const row = event.currentTarget;
    const existing = document.getElementById(`detail-arb-${arbNome.replace(/\s/g,'')}`);
    document.querySelectorAll('.tr-detail-row').forEach(r => r.remove());
    if (existing) return;

    let jogosArb = [];
    if (state.arbTab === 'arbitro') {
        jogosArb = state.jogos.filter(j => j.arbitro === arbNome);
    } else if (state.arbTab === 'assistente') {
        jogosArb = state.jogos.filter(j => j.assistente1 === arbNome || j.assistente2 === arbNome);
    } else if (state.arbTab === 'var') {
        jogosArb = state.jogos.filter(j => j.varArbitro === arbNome);
    }

    jogosArb.sort((a,b) => new Date(b.data) - new Date(a.data));

    const detailRow = document.createElement('tr');
    detailRow.id = `detail-arb-${arbNome.replace(/\s/g,'')}`;
    detailRow.className = 'tr-detail-row';
    detailRow.innerHTML = `
        <td colspan="17">
            <div class="tr-detail-container">
                <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                    <h3>Jogos do Atlético: ${arbNome} (${state.arbTab.charAt(0).toUpperCase() + state.arbTab.slice(1)})</h3>
                    <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                </div>
                <div class="table-responsive"><table class="stats-table referee-games-table">
                    <colgroup><col style="width:13%"><col style="width:23%"><col style="width:23%"><col style="width:9%"><col style="width:23%"><col style="width:9%"></colgroup>
                    <thead><tr><th>Data</th><th>Campeonato</th><th>Casa</th><th>Placar</th><th>Fora</th><th>Público</th></tr></thead>
                    <tbody>
                        ${jogosArb.map(j => `
                            <tr class="referee-game" data-game-index="${jogosArb.indexOf(j)}" tabindex="0" role="button" aria-expanded="false" title="Ver jogadores do Atlético que receberam cartões">
                                <td>${j.data.split('-').reverse().join('/')}</td>
                                <td>${j.campeonato}</td>
                                 <td>${j.casa}</td>
                                 <td><strong>${j.golsCasa} x ${j.golsFora}</strong></td>
                                 <td>${j.fora}</td>
                                 <td>${formatPublico(j.publico)}</td>
                             </tr>
                        `).join('')}
                    </tbody>
                </table></div>
            </div>
        </td>
    `;
    row.after(detailRow);
    detailRow.querySelectorAll('.referee-game').forEach(gameRow => {
        const toggle = () => {
            const opened = gameRow.nextElementSibling?.classList.contains('game-card-detail');
            detailRow.querySelectorAll('.game-card-detail').forEach(detail => detail.remove());
            detailRow.querySelectorAll('.referee-game').forEach(item => item.setAttribute('aria-expanded', 'false'));
            if (opened) return;
            const game = jogosArb[Number(gameRow.dataset.gameIndex)];
            const cards = (game.cartoesGalo || []).filter(card => Number(card.amarelo) > 0 || Number(card.red) > 0);
            const cardRow = document.createElement('tr');
            cardRow.className = 'game-card-detail';
            cardRow.innerHTML = `<td colspan="6"><div class="tr-detail-container"><h4>Jogadores do Atlético que receberam cartões</h4><table class="stats-table"><thead><tr><th>Jogador</th><th>Tipo de cartão</th></tr></thead><tbody>${cards.length ? cards.map(card => {
                const id = getGamePlayerGlobalId(card);
                const player = id ? getPlayerByGlobalId(id, game.temporada) : null;
                const types = [];
                if (Number(card.amarelo) > 0) types.push(`<span class="card-yellow">Amarelo (${Number(card.amarelo)})</span>`);
                if (Number(card.red) > 0) types.push(`<span class="card-red">Vermelho (${Number(card.red)})</span>`);
                return `<tr><td>${cardText(player?.nome_guerra || card.jogador)}</td><td>${types.join(' · ')}</td></tr>`;
            }).join('') : '<tr><td colspan="2">Nenhum jogador do Atlético recebeu cartão neste jogo.</td></tr>'}</tbody></table></div></td>`;
            gameRow.after(cardRow);
            gameRow.setAttribute('aria-expanded', 'true');
        };
        gameRow.addEventListener('click', toggle);
        gameRow.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
        });
    });
};

// EQUIPE DE ARBITRAGEM FUNCTIONS
const updateEquipeArbitragemFilters = () => {
    if (state.isUpdating) return;
    const fTemp = document.getElementById('ea-filter-temporada').value;
    const fCamp = document.getElementById('ea-filter-campeonato').value;
    const fAdv = document.getElementById('ea-filter-adversario').value;
    const fNac = document.getElementById('ea-filter-nacionalidade').value;
    const fArb = document.getElementById('ea-filter-arbitro').value;
    const fAss = document.getElementById('ea-filter-assistente').value;
    const fVar = document.getElementById('ea-filter-var').value;
    const fAnoDe = document.getElementById('ea-filter-ano-de').value;
    const fAnoAte = document.getElementById('ea-filter-ano-ate').value;

    const refereeFederations = new Map(state.arbitros.map(arb => [arb.nome, arb.federacao]));
    const getFilteredEquipe = (exclude) => state.jogos.filter(j => {
        if (exclude !== 'temporada' && fTemp && j.temporada !== fTemp) return false;
        if (exclude !== 'campeonato' && fCamp && j.campeonato !== fCamp) return false;
        if (exclude !== 'adversario' && fAdv && (j.casa !== fAdv && j.fora !== fAdv)) return false;
        
        const year = parseInt(j.data.substring(0,4));
        if (exclude !== 'ano-de' && fAnoDe && year < parseInt(fAnoDe)) return false;
        if (exclude !== 'ano-ate' && fAnoAte && year > parseInt(fAnoAte)) return false;
        
        if (exclude !== 'nacionalidade' && fNac) {
             if (refereeFederations.get(j.arbitro) !== fNac) return false;
        }

        if (exclude !== 'arbitro' && fArb && !normalizeString(j.arbitro).includes(normalizeString(fArb))) return false;
        if (exclude !== 'assistente' && fAss && !normalizeString(j.assistente1).includes(normalizeString(fAss)) && !normalizeString(j.assistente2).includes(normalizeString(fAss))) return false;
        if (exclude !== 'var' && fVar && !normalizeString(j.varArbitro).includes(normalizeString(fVar))) return false;

        return true;
    });

    populateFilter('ea-filter-temporada', [...new Set(getFilteredEquipe('temporada').map(j => j.temporada))]);
    populateFilter('ea-filter-campeonato', [...new Set(getFilteredEquipe('campeonato').map(j => j.campeonato))]);
    populateFilter('ea-filter-nacionalidade', [...new Set(state.arbitros.filter(a => a.nome !== 'Sem VAR' && a.federacao).map(a => a.federacao))]);
    
    const allYears = [...new Set(getFilteredEquipe().map(j => j.data.substring(0,4)))].sort((a,b) => b-a);
    populateFilter('ea-filter-ano-de', allYears);
    populateFilter('ea-filter-ano-ate', allYears);
    
    const valuesForFilter = (id, exclude) => {
        const values = new Set();
        getFilteredEquipe(exclude).forEach(j => {
            if (id === 'ea-filter-arbitro' && j.arbitro) values.add(j.arbitro);
            else if (id === 'ea-filter-assistente') {
                if (j.assistente1) values.add(j.assistente1);
                if (j.assistente2) values.add(j.assistente2);
            } else if (id === 'ea-filter-var' && j.varArbitro) values.add(j.varArbitro);
            else if (id === 'ea-filter-adversario') {
                if (j.casa) values.add(j.casa);
                if (j.fora) values.add(j.fora);
            }
        });
        return values;
    };
    const validArbitros = valuesForFilter('ea-filter-arbitro', 'arbitro');
    const validAssistentes = valuesForFilter('ea-filter-assistente', 'assistente');
    const validVars = valuesForFilter('ea-filter-var', 'var');
    const validAdversarios = valuesForFilter('ea-filter-adversario', 'adversario');
    const eaFilterFn = (field, validValues) => (item) => validValues.has(item[field]);

    const scheduleEquipeArbitragemRender = () => scheduleInputRender('equipe-arbitragem', renderEquipeArbitragem);
    setupAutocomplete('ea-filter-arbitro', 'arbitros', 'nome', eaFilterFn('nome', validArbitros), scheduleEquipeArbitragemRender, false);
    setupAutocomplete('ea-filter-assistente', 'arbitros', 'nome', eaFilterFn('nome', validAssistentes), scheduleEquipeArbitragemRender, false);
    setupAutocomplete('ea-filter-var', 'arbitros', 'nome', eaFilterFn('nome', validVars), scheduleEquipeArbitragemRender, false);
    setupAutocomplete('ea-filter-adversario', 'adversarios', 'clube', eaFilterFn('clube', validAdversarios), scheduleEquipeArbitragemRender, false);
};

const renderEquipeArbitragem = () => {
    updateEquipeArbitragemFilters();
    const grid = document.getElementById('equipe-arbitragem-grid-container');
    const fTemp = document.getElementById('ea-filter-temporada').value;
    const fAnoDe = document.getElementById('ea-filter-ano-de').value;
    const fAnoAte = document.getElementById('ea-filter-ano-ate').value;
    const fCamp = document.getElementById('ea-filter-campeonato').value;
    const fAdv = document.getElementById('ea-filter-adversario').value;
    const fNac = document.getElementById('ea-filter-nacionalidade').value;
    const fArb = document.getElementById('ea-filter-arbitro').value;
    const fAss = document.getElementById('ea-filter-assistente').value;
    const fVar = document.getElementById('ea-filter-var').value;

    const filterBindingAnchor = document.getElementById('ea-filter-temporada');
    if (!filterBindingAnchor.dataset.bound) {
        const scheduleEquipeRender = () => scheduleInputRender('equipe-arbitragem', renderEquipeArbitragem);
        ['ea-filter-temporada', 'ea-filter-campeonato', 'ea-filter-nacionalidade', 'ea-filter-ano-de', 'ea-filter-ano-ate'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', scheduleEquipeRender);
        });
        ['ea-filter-arbitro', 'ea-filter-assistente', 'ea-filter-var', 'ea-filter-adversario'].forEach(id => {
            document.getElementById(id)?.addEventListener('input', scheduleEquipeRender);
        });
        filterBindingAnchor.dataset.bound = 'true';
    }

    const profissionais = {};
    const arbitrosByName = new Map(state.arbitros.map(arb => [arb.nome, arb]));

    state.jogos.forEach(j => {
        if (fTemp && j.temporada !== fTemp) return;
        if (fAnoDe && parseInt(j.data.substring(0,4)) < parseInt(fAnoDe)) return;
        if (fAnoAte && parseInt(j.data.substring(0,4)) > parseInt(fAnoAte)) return;
        if (fCamp && j.campeonato !== fCamp) return;
        const op = j.casa === 'Atlético' ? j.fora : j.casa;
        if (fAdv && op !== fAdv) return;
        
        if (fArb && !normalizeString(j.arbitro).includes(normalizeString(fArb))) return;
        if (fAss && !normalizeString(j.assistente1).includes(normalizeString(fAss)) && !normalizeString(j.assistente2).includes(normalizeString(fAss))) return;
        if (fVar && !normalizeString(j.varArbitro).includes(normalizeString(fVar))) return;

        const p = (name, role) => {
            if (!name || name === 'N/I' || name === '-' || name === 'Sem VAR' || name.trim() === '') return;
            const arbInfo = arbitrosByName.get(name);
            if (fNac && arbInfo?.federacao !== fNac) return;
            
            if (!profissionais[name]) profissionais[name] = { 
                nome: name, 
                jogos: [], 
                roles: { 'Árbitro': 0, 'Assistente': 0, 'VAR': 0 }, 
                foto: arbInfo?.foto || 'https://via.placeholder.com/100',
                nacionalidade: arbInfo?.federacao || ''
            };
            profissionais[name].roles[role]++;
            profissionais[name].jogos.push(j);
        };

        p(j.arbitro, 'Árbitro');
        p(j.assistente1, 'Assistente');
        p(j.assistente2, 'Assistente');
        p(j.varArbitro, 'VAR');
    });

    const cards = Object.values(profissionais).sort((a,b) => b.jogos.length - a.jogos.length);
    
    grid.innerHTML = cards.length === 0 ? '<div style="grid-column:1/-1;text-align:center;padding:3rem;border-radius:8px;" class="detail-section-bg">Nenhum profissional encontrado.</div>' : 
        cards.map(c => {
            let primaryRole = 'Assistente';
            if (c.roles['Árbitro'] >= c.roles['Assistente'] && c.roles['Árbitro'] >= c.roles['VAR']) primaryRole = 'Árbitro';
            else if (c.roles['VAR'] >= c.roles['Árbitro'] && c.roles['VAR'] >= c.roles['Assistente']) primaryRole = 'VAR';
            
            return `
            <div class="artilheiro-card" onclick="showEquipeArbitragemDetail('${c.nome}', event)">
                <img src="${c.foto}">
                <h3>${c.nome}</h3>
                <div class="pos-nac">${primaryRole} ${c.nacionalidade ? `| ${c.nacionalidade}` : ''}</div>
                <div class="artilheiro-main-stat" style="color:var(--primary-color);">
                   <i class="fas fa-whistle"></i> ${c.jogos.length} <span>jogos</span>
                </div>
            </div>
            `;
        }).join('');
};

window.showEquipeArbitragemDetail = (name, event) => {
    const card = event.currentTarget;
    const existing = document.getElementById(`detail-ea-${name.replace(/\s/g,'')}`);
    document.querySelectorAll('.detail-inline-container').forEach(d => d.remove());
    if (existing) return;

    let totalV=0, totalE=0, totalD=0;
    const statsByCamp = {};
    const jList = [];

    state.jogos.forEach(j => {
        if (j.arbitro === name || j.assistente1 === name || j.assistente2 === name || j.varArbitro === name) {
            jList.push(j);
            const isCasa = j.casa === 'Atlético';
            const gGalo = parseInt(isCasa ? j.golsCasa : j.golsFora);
            const gAdv  = parseInt(isCasa ? j.golsFora : j.golsCasa);
            let v=0, e=0, d=0;
            if (gGalo > gAdv) v=1; else if (gGalo === gAdv) e=1; else d=1;
            totalV+=v; totalE+=e; totalD+=d;
            
            if (!statsByCamp[j.temporada]) statsByCamp[j.temporada] = { t: j.temporada, jogos:0, v:0, e:0, d:0 };
            statsByCamp[j.temporada].jogos++; statsByCamp[j.temporada].v += v; statsByCamp[j.temporada].e += e; statsByCamp[j.temporada].d += d;
        }
    });

    const tbByTemp = Object.values(statsByCamp).sort((a,b)=>b.t-a.t).map(s => {
        const aprov = s.jogos > 0 ? ((s.v*3 + s.e) / (s.jogos*3) * 100).toFixed(1) : 0;
        return `<tr><td>${s.t}</td><td>${s.jogos}</td><td style="color:#27ae60">${s.v}</td><td style="color:#f39c12">${s.e}</td><td style="color:#e74c3c">${s.d}</td><td><strong>${aprov}%</strong></td></tr>`;
    }).join('');

    const tbJogos = jList.sort((a,b)=>new Date(b.data) - new Date(a.data)).map(j => {
        let roleAtuacao = [];
        if(j.arbitro===name) roleAtuacao.push('Árbitro');
        if(j.assistente1===name||j.assistente2===name) roleAtuacao.push('Assistente');
        if(j.varArbitro===name) roleAtuacao.push('VAR');
        return `<tr><td>${j.data.split('-').reverse().join('/')}</td><td>${j.campeonato}</td><td>${j.casa}</td><td><strong>${j.golsCasa} x ${j.golsFora}</strong></td><td>${j.fora}</td><td>${roleAtuacao.join(' / ')}</td></tr>`;
    }).join('');

    const calcTotalAprov = jList.length > 0 ? ((totalV*3 + totalE) / (jList.length*3) * 100).toFixed(1) : 0;

    const detail = document.createElement('div');
    detail.id = `detail-ea-${name.replace(/\s/g,'')}`;
    detail.className = 'detail-inline-container';
    detail.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
            <h3>Resumo de Estatísticas: ${name}</h3>
            <button class="btn-icon" onclick="this.closest('.detail-inline-container').remove()"><i class="fas fa-times"></i></button>
        </div>
        
        <div style="margin-bottom:1rem; font-size:1.1rem;">
            <strong>Total de Jogos Envolvidos:</strong> ${jList.length} &nbsp;|&nbsp;
            <strong>Vitórias (Galo):</strong> <span style="color:#27ae60">${totalV}</span> &nbsp;|&nbsp;
            <strong>Empates:</strong> <span style="color:#f39c12">${totalE}</span> &nbsp;|&nbsp;
            <strong>Derrotas:</strong> <span style="color:#e74c3c">${totalD}</span> &nbsp;|&nbsp;
            <strong>Aproveitamento: ${calcTotalAprov}%</strong>
        </div>

        <div class="form-grid" style="gap:2rem;">
            <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none;">
                <div class="stats-section-title">Por Temporada</div>
                <table class="stats-table" style="text-align:center;">
                    <thead><tr><th style="padding-left:1rem;">Temporada</th><th>Jogos</th><th>V</th><th>E</th><th>D</th><th>% Aprov</th></tr></thead>
                    <tbody>${tbByTemp}</tbody>
                </table>
            </div>
            
            <div class="stats-section detail-section-bg" style="margin:0; box-shadow:none;">
                <div class="stats-section-title">Todos os Jogos</div>
                <div style="max-height: 250px; overflow-y: auto;">
                    <table class="stats-table">
                        <thead><tr><th>Data</th><th>Camp.</th><th>Casa</th><th>Placar</th><th>Fora</th><th>Função</th></tr></thead>
                        <tbody>${tbJogos}</tbody>
                    </table>
                </div>
            </div>
        </div>
    `;
    card.after(detail);
};

// JOGOS FUNCTIONS
const renderJogos = () => {
    const tableBody = document.getElementById('table-body-jogos');
    const fTemp = document.getElementById('filter-temporada').value;
    const fCamp = document.getElementById('filter-campeonato').value;
    const fRod = document.getElementById('filter-rodada').value;
    const fCasa = document.getElementById('filter-casa').value;
    const fFora = document.getElementById('filter-fora').value;
    const fEst = document.getElementById('filter-estadio').value;
    const fArb = document.getElementById('filter-arbitro').value;
    const fAsst = document.getElementById('filter-assistente').value;
    const fVar = document.getElementById('filter-var').value;
    const fMax = document.getElementById('filter-publico-max').value;

    let filtered = [...state.jogos];
    if (fTemp) filtered = filtered.filter(j => (j.temporada || j.data?.substring(0, 4) || '').toString().toLowerCase().includes(fTemp.toLowerCase()));
    if (fCamp) filtered = filtered.filter(j => (j.campeonato || '').toString().toLowerCase().includes(fCamp.toLowerCase()));
    // Valor exato quando a rodada/fase existe ("1ª rodada" não traz a 11ª;
    // "Final" não traz "Semifinal"); senão, busca parcial enquanto se digita.
    const rodadas = new Set(state.jogos.map(j => (j.rodada || '').toString().trim().toLowerCase()));
    const matchRodada = (jogo, termo) => {
        const busca = termo.trim().toLowerCase();
        const rodada = (jogo.rodada || '').toString().trim().toLowerCase();
        return rodadas.has(busca) ? rodada === busca : rodada.includes(busca);
    };
    if (fRod) filtered = filtered.filter(j => matchRodada(j, fRod));
    if (fCasa) filtered = filtered.filter(j => (j.casa || '').toString().toLowerCase().includes(fCasa.toLowerCase()));
    if (fFora) filtered = filtered.filter(j => (j.fora || '').toString().toLowerCase().includes(fFora.toLowerCase()));
    if (fEst) filtered = filtered.filter(j => (j.estadio || '').toString().toLowerCase().includes(fEst.toLowerCase()));
    if (fArb) filtered = filtered.filter(j => (j.arbitro || '').toString().toLowerCase().includes(fArb.toLowerCase()));
    if (fAsst) filtered = filtered.filter(j => 
        (j.assistente1 || '').toLowerCase().includes(fAsst.toLowerCase()) || 
        (j.assistente2 || '').toLowerCase().includes(fAsst.toLowerCase())
    );
    if (fVar) filtered = filtered.filter(j => (j.varArbitro || '').toLowerCase().includes(fVar.toLowerCase()));
    if (fMax) filtered = filtered.filter(j => (j.publico === 'N/I' ? 0 : parseInt(j.publico || 0)) <= parseInt(fMax || 9999999));

    // Ordenação Dinâmica
    const sorted = sortInternal(filtered, 'jogos-table');
    const paginated = sorted.slice((state.currentPage - 1) * state.rowsPerPage, state.currentPage * state.rowsPerPage);

    // Lógica de Filtros Encadeados para Autocomplete
    const getOtherJogosFilters = (excludeId) => {
        return {
            temporada: excludeId === 'filter-temporada' ? '' : document.getElementById('filter-temporada').value,
            campeonato: excludeId === 'filter-campeonato' ? '' : document.getElementById('filter-campeonato').value,
            rodada: excludeId === 'filter-rodada' ? '' : document.getElementById('filter-rodada').value,
            casa: excludeId === 'filter-casa' ? '' : document.getElementById('filter-casa').value,
            fora: excludeId === 'filter-fora' ? '' : document.getElementById('filter-fora').value,
            estadio: excludeId === 'filter-estadio' ? '' : document.getElementById('filter-estadio').value,
            arbitro: excludeId === 'filter-arbitro' ? '' : document.getElementById('filter-arbitro').value,
            assistente: excludeId === 'filter-assistente' ? '' : document.getElementById('filter-assistente').value,
            var: excludeId === 'filter-var' ? '' : document.getElementById('filter-var').value,
        };
    };

    const cascadingValues = (id) => {
        const others = getOtherJogosFilters(id);
        const values = new Set();
        state.jogos.forEach(j => {
            const match = (!others.temporada || (j.temporada || j.data?.substring(0, 4) || '').toString().toLowerCase().includes(others.temporada.toLowerCase())) &&
                          (!others.campeonato || (j.campeonato || '').toString().toLowerCase().includes(others.campeonato.toLowerCase())) &&
                          (!others.rodada || matchRodada(j, others.rodada)) &&
                          (!others.casa || (j.casa || '').toString().toLowerCase().includes(others.casa.toLowerCase())) &&
                          (!others.fora || (j.fora || '').toString().toLowerCase().includes(others.fora.toLowerCase())) &&
                          (!others.estadio || (j.estadio || '').toString().toLowerCase().includes(others.estadio.toLowerCase())) &&
                          (!others.arbitro || (j.arbitro || '').toString().toLowerCase().includes(others.arbitro.toLowerCase())) &&
                          (!others.assistente || ((j.assistente1 || '').toLowerCase().includes(others.assistente.toLowerCase()) || (j.assistente2 || '').toLowerCase().includes(others.assistente.toLowerCase()))) &&
                          (!others.var || (j.varArbitro || '').toLowerCase().includes(others.var.toLowerCase()));
            
            if (!match) return;
            if (id === 'filter-temporada' && j.temporada) values.add(j.temporada);
            else if (id === 'filter-campeonato' && j.campeonato) values.add(j.campeonato);
            else if (id === 'filter-rodada' && j.rodada) values.add(j.rodada);
            else if (id === 'filter-casa' && j.casa) values.add(j.casa);
            else if (id === 'filter-fora' && j.fora) values.add(j.fora);
            else if (id === 'filter-estadio' && j.estadio) values.add(j.estadio);
            else if (id === 'filter-arbitro' && j.arbitro) values.add(j.arbitro);
            else if (id === 'filter-assistente') {
                if (j.assistente1) values.add(j.assistente1);
                if (j.assistente2) values.add(j.assistente2);
            } else if (id === 'filter-var' && j.varArbitro) values.add(j.varArbitro);
        });
        return values;
    };
    const cascadingFilter = (field, values) => (item) => values.has(item[field]);
    const validTemporadas = cascadingValues('filter-temporada');
    const validCampeonatos = cascadingValues('filter-campeonato');
    const validRodadas = cascadingValues('filter-rodada');
    const validCasas = cascadingValues('filter-casa');
    const validForas = cascadingValues('filter-fora');
    const validEstadios = cascadingValues('filter-estadio');
    const validArbitros = cascadingValues('filter-arbitro');
    const validAssistentes = cascadingValues('filter-assistente');
    const validVars = cascadingValues('filter-var');

    setupAutocomplete('filter-temporada', 'jogos', 'temporada', cascadingFilter('temporada', validTemporadas), null, false);
    setupAutocomplete('filter-campeonato', 'jogos', 'campeonato', cascadingFilter('campeonato', validCampeonatos), null, false);
    setupAutocomplete('filter-rodada', 'jogos', 'rodada', cascadingFilter('rodada', validRodadas), null, false);
    setupAutocomplete('filter-casa', 'adversarios', 'clube', cascadingFilter('clube', validCasas), null, false);
    setupAutocomplete('filter-fora', 'adversarios', 'clube', cascadingFilter('clube', validForas), null, false);
    setupAutocomplete('filter-estadio', 'estadios', 'nome', cascadingFilter('nome', validEstadios), null, false);
    setupAutocomplete('filter-arbitro', 'arbitros', 'nome', cascadingFilter('nome', validArbitros), null, false);
    setupAutocomplete('filter-assistente', 'arbitros', 'nome', cascadingFilter('nome', validAssistentes), null, false);
    setupAutocomplete('filter-var', 'arbitros', 'nome', cascadingFilter('nome', validVars), null, false);

    // Bind inputs to re-filter
    ['filter-temporada', 'filter-campeonato', 'filter-rodada', 'filter-casa', 'filter-fora', 'filter-estadio', 'filter-arbitro', 'filter-assistente', 'filter-var', 'filter-publico-max'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.dataset.filterBound) {
            el.addEventListener('input', () => {
                state.currentPage = 1;
                scheduleInputRender('jogos', renderJogos);
            });
            el.dataset.filterBound = 'true';
        }
    });

    // Clear filters button
    const clearBtn = document.getElementById('btn-clear-filters');
    if (clearBtn && !clearBtn.dataset.bound) {
        clearBtn.onclick = () => {
            ['filter-temporada', 'filter-campeonato', 'filter-rodada', 'filter-casa', 'filter-fora', 'filter-estadio', 'filter-arbitro', 'filter-assistente', 'filter-var', 'filter-publico-max'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            state.currentPage = 1;
            renderJogos();
        };
        clearBtn.dataset.bound = 'true';
    }

    tableBody.innerHTML = paginated.map(j => {
        const pub = formatPublico(j.publico);
        const ren = formatRenda(j.renda);
        const tic = (j.publico > 0 && j.renda !== 'N/I') ? formatCurrency(j.renda / j.publico) : 'N/I';
        const adminActions = isAdmin()
            ? `<button class="action-btn" onclick="editJogo(${j.id})" title="Editar"><i class="fas fa-edit"></i></button><button class="action-btn" onclick="deleteJogo(${j.id})" title="Excluir"><i class="fas fa-trash-alt delete"></i></button>`
            : '';
        return `<tr><td>${j.data.split('-').reverse().join('/')}</td><td>${j.campeonato}</td><td>${j.rodada || '-'}</td><td>${j.casa}</td><td><strong>${j.golsCasa} x ${j.golsFora}</strong></td><td>${j.fora}</td><td>${j.arbitro}</td><td>${pub}</td><td>${ren}</td><td>${tic}</td><td class="actions"><button class="action-btn view-btn" onclick="showJogoDetail(${j.id}, event)" title="Visualizar Detalhes"><i class="fas fa-search"></i></button>${adminActions}</td></tr>`;
    }).join('');
};

window.showJogoDetail = (jogoId, event) => {
    const row = event.currentTarget.closest('tr');
    const existing = document.getElementById(`detail-jogo-${jogoId}`);
    document.querySelectorAll('.tr-detail-row').forEach(r => r.remove());
    if (existing) return;

    const j = state.jogos.find(x => x.id === jogoId);
    if (!j) return;

    const detailHtml = `
        <tr id="detail-jogo-${jogoId}" class="tr-detail-row">
            <td colspan="11">
                <div class="tr-detail-container detail-section-bg" style="margin: 10px 0; animation: slideDown 0.3s ease-out;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; padding-bottom:1rem; border-bottom:1px solid #ddd;">
                        <h3 style="margin:0; color:var(--primary-color);">Ficha Técnica do Jogo</h3>
                        <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    
                    <div class="form-grid" style="gap:1.5rem;">
                        <div class="stats-section detail-section-bg" style="margin:0;">
                            <div class="stats-section-title">Informações Gerais</div>
                            <div style="padding:1rem;">
                                <p><strong>Data:</strong> ${j.data.split('-').reverse().join('/')}</p>
                                <p><strong>Campeonato:</strong> ${j.campeonato} (${j.rodada})</p>
                                <p><strong>Estádio:</strong> ${j.estadio} - ${j.estadioEstado || ''} / ${j.estadioPais || ''}</p>
                                <p><strong>Técnico Galo:</strong> ${j.tecnicoGalo}</p>
                                <p><strong>Técnico Adv:</strong> ${j.tecnicoAdv}</p>
                                <p><strong>Observações:</strong> ${j.observacao || '-'}</p>
                            </div>
                        </div>
                        
                        <div class="stats-section detail-section-bg" style="margin:0;">
                            <div class="stats-section-title">Financeiro e Arbitragem</div>
                            <div style="padding:1rem;">
                                <p><strong>Público:</strong> ${j.publico === 'N/I' ? 'Não Identificado' : parseInt(j.publico).toLocaleString()}</p>
                                <p><strong>Renda:</strong> ${j.renda === 'N/I' ? 'Não Identificada' : formatCurrency(j.renda)}</p>
                                <p><strong>Ticket Médio:</strong> ${(j.publico > 0 && j.renda !== 'N/I') ? formatCurrency(j.renda / j.publico) : 'N/I'}</p>
                                <hr>
                                <p><strong>Árbitro:</strong> ${j.arbitro}</p>
                                <p><strong>Assistente 1:</strong> ${j.assistente1 || '-'}</p>
                                <p><strong>Assistente 2:</strong> ${j.assistente2 || '-'}</p>
                                <p><strong>VAR:</strong> ${j.varArbitro || '-'}</p>
                            </div>
                        </div>
                    </div>

                    <div class="stats-section detail-section-bg" style="margin-top:1.5rem;">
                        <div class="stats-section-title">Escalação do Atlético</div>
                        <div style="overflow-x:auto;">
                            <table class="stats-table" style="font-size:0.85rem;">
                                <thead>
                                    <tr>
                                        <th>Jogador</th>
                                        <th>Posição</th>
                                        <th>GM</th>
                                        <th>Min (Tempo)</th>
                                        <th>GS</th>
                                        <th>Min (Tempo)</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${j.lineupGalo?.map(p => `
                                        <tr>
                                            <td><strong>${p.jogador}</strong></td>
                                            <td>${p.posicao}</td>
                                            <td style="color:#27ae60; font-weight:bold;">${p.golsCount || 0}</td>
                                            <td>${(p.golsMin || []).map((m, idx) => `${m}' (${p.golsTempo?.[idx] || 1}T)`).join(', ') || '-'}</td>
                                            <td style="color:#e74c3c; font-weight:bold;">${p.gsCount || 0}</td>
                                            <td>${(p.gsMin || []).map((m, idx) => `${m}' (${p.gsTempo?.[idx] || 1}T)`).join(', ') || '-'}</td>
                                            <td>${p.titular ? '<span class="badge" style="background:#fff9e6; color:#b8962d; border: 1px solid #d4af37;">Titular</span>' : '<span class="badge" style="background:#f5f5f5; color:#666;">Reserva</span>'}</td>
                                        </tr>
                                    `).join('')}
                                    ${(j.gcFavorList || []).length > 0 ? `
                                        <tr class="highlight-success-bg">
                                            <td><strong>Gol Contra (Favor)</strong></td>
                                            <td>-</td>
                                            <td style="color:#27ae60; font-weight:bold;">${j.gcFavorList.length}</td>
                                            <td>${j.gcFavorList.map(gc => `${gc.min}' (${gc.tempo}T)`).join(', ')}</td>
                                            <td>0</td>
                                            <td>-</td>
                                            <td>-</td>
                                        </tr>
                                    ` : ''}
                                    ${(j.gcContraList || []).length > 0 ? `
                                         <tr class="highlight-error-bg">
                                             <td><strong>Gol Contra (Contra)</strong></td>
                                             <td>-</td>
                                             <td>0</td>
                                             <td>-</td>
                                             <td style="color:#e74c3c; font-weight:bold;">${j.gcContraList.length}</td>
                                             <td>${j.gcContraList.map(gc => `${gc.min}' (${gc.tempo}T)`).join(', ')}</td>
                                             <td>-</td>
                                         </tr>
                                     ` : ''}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', detailHtml);
    if (!isUsableMediaSrc(rawPhoto) && photoCandidates.length && window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) {
        const imgEl = document.getElementById(detailImgId);
        if (imgEl) void loadFirstUsableCoachPhoto(photoCandidates, [imgEl]);
    }
};

const populateFilter = (id, values) => {
    const s = document.getElementById(id); 
    if(!s) return; 
    
    const curValue = s.value;
    const sortedValues = [...new Set(values)].sort();
    
    // Comparar se as opções mudaram antes de reconstruir o DOM
    const currentOptions = Array.from(s.options).map(o => o.value).filter(v => v !== "");
    const isSame = sortedValues.length === currentOptions.length && sortedValues.every((v, i) => v === currentOptions[i]);
    
    if (isSame && s.options.length > 0) return;

    // Marcamos como atualização interna para evitar loop de eventos
    state.isUpdating = true;
    s.innerHTML = '<option value="">Selecione...</option>' + 
                  sortedValues.map(v => `<option value="${v}" ${v === curValue ? 'selected' : ''}>${v}</option>`).join('');
    
    // Pequeno timeout para limpar a flag após o ciclo de renderização do DOM
    setTimeout(() => state.isUpdating = false, 50);
};

window._autocompleteFilters = window._autocompleteFilters || {};

// O carregamento inicial de jogadores pode demorar por causa das fotos em
// Base64. A busca da escalação traz apenas os campos necessários e somente os
// atletas compatíveis com o texto digitado, sem escrever no IndexedDB.
const playerSeasonLookups = new Map();
const hydratePlayersForSeason = async (season, term) => {
    const normalizedSeason = String(season || '').trim();
    const searchTerm = String(term || '').trim();
    if (!normalizedSeason || !searchTerm || !supabaseClient) return [];

    const lookupKey = `${normalizedSeason}:${normalizeString(searchTerm)}`;
    if (playerSeasonLookups.has(lookupKey)) return playerSeasonLookups.get(lookupKey);

    const lookup = supabaseClient
        .from('jogadores')
        .select('id, id_jogador, nome_completo, nome_guerra, posicao, temporada, nacionalidade, nascimento')
        .eq('temporada', normalizedSeason)
        .ilike('nome_guerra', `%${searchTerm}%`)
        .limit(20)
        .then(({ data, error }) => {
            if (error || !data) {
                if (error) console.warn(`Não foi possível buscar jogadores da temporada ${normalizedSeason}.`, error);
                return [];
            }

            attachMediaAccessors('jogadores', data);
            data.forEach(jogador => {
                const index = state.jogadores.findIndex(item => String(item.id) === String(jogador.id));
                if (index >= 0) state.jogadores[index] = jogador;
                else state.jogadores.push(jogador);
            });
            playerGlobalIndex = null;
            window._autocompleteLookupCache?.delete(state.jogadores);
            return data;
        })
        .catch(error => {
            console.warn(`Não foi possível buscar jogadores da temporada ${normalizedSeason}.`, error);
            return [];
        });

    playerSeasonLookups.set(lookupKey, lookup);
    return lookup;
};

const setupAutocomplete = (id, sourceKey, field, filterFn = null, onSelect = null, showQuickAdd = true) => {
    const inp = document.getElementById(id); if (!inp) return;

    // Suprime sugestões/histórico nativo do navegador para exibir apenas o autocomplete do projeto.
    inp.setAttribute?.('autocomplete', 'off');
    inp.setAttribute?.('autocorrect', 'off');
    inp.setAttribute?.('spellcheck', 'false');

    if (!window._autocompleteOutsideClickBound) {
        document.addEventListener('click', (event) => {
            document.querySelectorAll('.autocomplete-results').forEach(dropdown => {
                const container = dropdown.closest('.autocomplete-container');
                if (!container?.contains(event.target)) dropdown.remove();
            });
        });
        window._autocompleteOutsideClickBound = true;
    }
    
    // Atualiza o filtro no registro global para que o listener o use dinamicamente
    window._autocompleteFilters[id] = filterFn;

    // Se Já estiver vinculado, apenas atualiza a fonte de dados e retorna
    if (inp.dataset.autocompleteBound) {
        inp.dataset.sourceKey = sourceKey;
        inp.dataset.field = field;
        return;
    }
    inp.dataset.autocompleteBound = 'true';
    inp.dataset.sourceKey = sourceKey;
    inp.dataset.field = field;

    let cont = inp.parentElement;
    // Ensure the wrapper exists for relative positioning
    if (!cont.classList.contains('autocomplete-container')) {
        const wrapper = document.createElement('div');
        wrapper.className = 'autocomplete-container';
        inp.parentNode.insertBefore(wrapper, inp);
        wrapper.appendChild(inp);
        cont = wrapper;
    }
    
    let selectedIndex = -1;

    inp.addEventListener('input', (e) => {
        inp._autocompleteInputVersion = (inp._autocompleteInputVersion || 0) + 1;
        const val = e.target.value.toLowerCase(); 
        const old = cont.querySelector('.autocomplete-results'); 
        if (old) old.remove();
        selectedIndex = -1;
        
        if (val.length < 1) return;
        const normVal = normalizeString(val);
        const currentSourceKey = inp.dataset.sourceKey || sourceKey;
        const currentField = inp.dataset.field || field;
        const currentFilterFn = window._autocompleteFilters[id];
        
        const ds = state[currentSourceKey];
        // A escalação não pode sugerir novamente um nome já preenchido em
        // outra linha. Esta barreira fica no próprio gerador de resultados,
        // independentemente de filtros opcionais ou de IDs legados.
        const isLineupPlayerInput = currentSourceKey === 'jogadores' && Boolean(inp.closest('#lineup-galo-body'));
        const selectedLineupNames = isLineupPlayerInput
            ? new Set(
                Array.from(document.querySelectorAll('#lineup-galo-body .line-player-inp'))
                    .filter(otherInput => otherInput !== inp)
                    .map(otherInput => normalizeString(otherInput.value).trim())
                    .filter(Boolean)
            )
            : null;
        // Prepara cada fonte uma vez; digitar não renormaliza nem ordena o
        // histórico inteiro de jogadores e jogos novamente.
        window._autocompleteLookupCache ||= new WeakMap();
        let sourceCache = window._autocompleteLookupCache.get(ds);
        if (!sourceCache || sourceCache.length !== ds.length) {
            sourceCache = { length: ds.length, fields: new Map() };
            window._autocompleteLookupCache.set(ds, sourceCache);
        }
        if (!sourceCache.fields.has(currentField)) {
            sourceCache.fields.set(currentField, ds.map(item => ({ item, text: normalizeString(item[currentField]), label: String(item[currentField] || '') }))
                .sort((a, b) => a.label.localeCompare(b.label)));
        }
        const textMatches = sourceCache.fields.get(currentField);

        // O filtro encadeado pode consultar todos os jogos para cada candidato.
        // Interromper após preencher o dropdown mantém o custo limitado por tecla.
        const resultNameCounts = new Map();
        const results = [];
        const seen = new Set();
        for (const entry of textMatches) {
            if (!entry.text.includes(normVal)) continue;
            const item = entry.item;
            if (typeof currentFilterFn === 'function' && !currentFilterFn(item)) continue;
            if (selectedLineupNames?.has(entry.text.trim())) continue;
            if (currentSourceKey !== 'jogadores' && seen.has(item[currentField])) continue;
            seen.add(item[currentField]);
            results.push(item);
            resultNameCounts.set(item[currentField], (resultNameCounts.get(item[currentField]) || 0) + 1);
            if (results.length === 20) break;
        }

        // Em jogos históricos, o atleta pode não ter chegado no carregamento
        // inicial. Busca a temporada em segundo plano e reabre a lista assim
        // que os dados forem recebidos.
        if (currentSourceKey === 'jogadores' && results.length === 0) {
            const gameSeason = document.getElementById('game-temporada')?.value;
            const typedValue = e.target.value;
            clearTimeout(inp._playerLookupTimer);
            inp._playerLookupTimer = setTimeout(() => void hydratePlayersForSeason(gameSeason, typedValue).then(players => {
                if (players.length > 0 && inp.isConnected && inp.value === typedValue) {
                    inp.dispatchEvent(new Event('input'));
                }
            }), 250);
        }
        
        const drop = document.createElement('div'); 
        drop.className = 'autocomplete-results';
        // Na última linha da escalação não há espaço abaixo do campo: abre a
        // lista para cima para ela não ficar escondida pelo botão de adicionar.
        const lineupRow = inp.closest('#lineup-galo-body tr');
        if (lineupRow && lineupRow === lineupRow.parentElement.lastElementChild) {
            drop.classList.add('autocomplete-results-upward');
        }
        
        results.forEach((res, idx) => {
            const item = document.createElement('div'); 
            item.className = 'autocomplete-item'; 
            const duplicateName = currentSourceKey === 'jogadores' && resultNameCounts.get(res[currentField]) > 1;
            const label = duplicateName
                ? `${res[currentField]} — ${res.nascimento || 'nascimento não informado'} (${res.posicao || 'sem posição'})`
                : res[currentField];
            if (currentSourceKey === 'adversarios' && ['game-casa', 'game-fora'].includes(id)) {
                const crestSrc = getClubCrest(res[currentField]);
                item.classList.add('club-autocomplete-item');
                if (crestSrc) {
                    const crest = document.createElement('img');
                    crest.className = 'club-autocomplete-crest';
                    crest.src = crestSrc;
                    crest.alt = '';
                    item.appendChild(crest);
                }
                const text = document.createElement('span');
                text.textContent = label;
                item.appendChild(text);
            } else {
                item.textContent = label;
            }
            item.onclick = () => { 
                inp.value = res[currentField]; 
                drop.remove(); 
                if (typeof onSelect === 'function') onSelect(res);
                inp.dispatchEvent(new Event('change')); 
                inp.dispatchEvent(new Event('blur')); 
            };
            drop.appendChild(item);
        });
        
        const shouldOfferRefereeRegistration = currentSourceKey === 'arbitros' && results.length === 0;
        if (showQuickAdd && isAdmin() && (currentSourceKey !== 'arbitros' || shouldOfferRefereeRegistration)) {
            const add = document.createElement('div'); 
            add.className = 'autocomplete-item new-item'; 
            add.innerHTML = currentSourceKey === 'arbitros'
                ? `<i class="fas fa-plus-circle"></i> Cadastrar árbitro "${e.target.value}"`
                : `<i class="fas fa-plus-circle"></i> + Novo "${e.target.value}"`;
            add.onclick = () => { drop.remove(); openQuickAddModal(sourceKey, e.target.value, id); };
            drop.appendChild(add); 
        }
        
        if (drop.children.length > 0) {
            selectedIndex = 0;
            drop.children[0].classList.add('selected');
        }

        cont.appendChild(drop);
    });

    inp.addEventListener('keydown', (e) => {
        const drop = cont.querySelector('.autocomplete-results');
        if (!drop) return;
        const items = drop.querySelectorAll('.autocomplete-item');
        if (items.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            selectedIndex++;
            if (selectedIndex >= items.length) selectedIndex = 0;
            updateSelection(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            selectedIndex--;
            if (selectedIndex < 0) selectedIndex = items.length - 1;
            updateSelection(items);
        } else if (e.key === 'Enter') {
            if (selectedIndex > -1) {
                e.preventDefault();
                items[selectedIndex].click();
            }
        }
    });

    const updateSelection = (items) => {
        items.forEach((item, idx) => {
            item.classList.toggle('selected', idx === selectedIndex);
            if (idx === selectedIndex) {
                item.scrollIntoView({ block: 'nearest' });
            }
        });
    };

};

const openQuickAddModal = (type, initialValue, targetInputId, options = {}) => {
    if (!requireAdmin('Apenas o administrador pode cadastrar informações.')) return;

    window._quickAddCallback = typeof options.onSaved === 'function' ? options.onSaved : null;
    const safeInitialValue = escapeCadastroOption(initialValue ?? '');
    const defaultSeason = String(
        options.temporada
        || document.getElementById('game-temporada')?.value
        || state.fixedSeason
        || new Date().getFullYear()
    ).trim();
    const defaultPosicao = options.defaultPosicao || '';
    const isPastSeason = defaultSeason !== '' && defaultSeason !== String(new Date().getFullYear());

    const tabNames = { adversarios: 'Adversário', estadios: 'Estádio', arbitros: 'Árbitro', competicoes: 'Competição', jogadores: 'Jogador' };
    const name = tabNames[type];
    const existingQuickModal = document.getElementById('quick-add-modal');
    if (existingQuickModal) existingQuickModal.remove();

    const miniModal = document.createElement('div');
    miniModal.id = 'quick-add-modal';
    miniModal.className = 'modal-overlay';
    miniModal.style.cssText = `
        position: fixed; inset: 0; z-index: 100005;
        background: rgba(0,0,0,0.55);
        display: flex; align-items: center; justify-content: center;
        padding: 1rem;
    `;
    let formHtml = '';
    if(type === 'competicoes') {
        formHtml = `<div class="form-group"><label>Campeonato *</label><input type="text" id="qa-campeonato" required value="${safeInitialValue}"></div><div class="form-group"><label>Tipo *</label><select id="qa-tipo" required><option value="">Selecione</option><option value="Regional">Regional</option><option value="Nacional">Nacional</option><option value="Internacional">Internacional</option></select></div>`;
    } else if(type === 'estadios') {
        formHtml = `<div class="form-group"><label>Nome *</label><input type="text" id="qa-nome" required value="${safeInitialValue}"></div><div class="form-grid"><div class="form-group"><label>Estado *</label><input type="text" id="qa-estado" required></div><div class="form-group"><label>País *</label><input type="text" id="qa-pais" required value="Brasil"></div></div><div class="form-group"><label>Mandante</label><input type="text" id="qa-mandante"></div><div class="form-group"><label>Foto (Cole)</label><div class="paste-area" id="qa-paste-estadio">Ctrl+V</div><input type="hidden" id="qa-foto"></div>`;
    } else if(type === 'adversarios') {
        formHtml = `<div class="form-group"><label>Clube *</label><input type="text" id="qa-clube" required value="${safeInitialValue}"></div><div class="form-grid"><div class="form-group"><label>Estado *</label><input type="text" id="qa-estado" required></div><div class="form-group"><label>País *</label><input type="text" id="qa-pais" required value="Brasil"></div></div><div class="form-group"><label>Escudo (Cole)</label><div class="paste-area" id="qa-paste-adversario">Ctrl+V</div><input type="hidden" id="qa-escudo"></div>`;
    } else if(type === 'arbitros') {
        formHtml = `<div class="form-group"><label>Nome *</label><input type="text" id="qa-nome" required value="${safeInitialValue}"></div><div class="form-grid"><div class="form-group"><label>País *</label><input type="text" id="qa-federacao" required value="Brasil"></div></div><div class="form-group"><label>Foto (Cole)</label><div class="paste-area" id="qa-paste-arbitro">Ctrl+V</div><input type="hidden" id="qa-foto"></div>`;
    } else if (type === 'jogadores') {
        const posVal = defaultPosicao || '';
        formHtml = `
            <div class="form-group"><label>Nome Completo *</label><input type="text" id="qa-nome-completo" required></div>
            <div class="form-group"><label>Nome de Guerra *</label><input type="text" id="qa-nome-guerra" required value="${safeInitialValue}"></div>
            <div class="form-grid">
                <div class="form-group"><label>Posição *</label><select id="qa-pos" required><option value="">Selecione</option><option value="Goleiro" ${posVal === 'Goleiro' ? 'selected' : ''}>Goleiro</option><option value="Lateral-Direito" ${posVal === 'Lateral-Direito' ? 'selected' : ''}>Lateral-Direito</option><option value="Lateral-Esquerdo" ${posVal === 'Lateral-Esquerdo' ? 'selected' : ''}>Lateral-Esquerdo</option><option value="Zagueiro" ${posVal === 'Zagueiro' ? 'selected' : ''}>Zagueiro</option><option value="Volante" ${posVal === 'Volante' ? 'selected' : ''}>Volante</option><option value="Meia" ${posVal === 'Meia' ? 'selected' : ''}>Meia</option><option value="Atacante" ${posVal === 'Atacante' ? 'selected' : ''}>Atacante</option><option value="Técnico" ${posVal === 'Técnico' ? 'selected' : ''}>Técnico</option></select></div>
                <div class="form-group"><label>Temporada *</label><input type="text" id="qa-temporada" required value="${escapeCadastroOption(defaultSeason)}"></div>
            </div>
            <div class="form-grid">
                <div class="form-group"><label>Nascimento</label><input type="date" id="qa-nascimento"></div>
                <div class="form-group"><label>Nacionalidade *</label><input type="text" id="qa-nacionalidade" required value="Brasil"></div>
            </div>
            <div class="form-grid">
                <div class="form-group"><label>Número</label><input type="number" id="qa-numero"></div>
                <div class="form-group" style="align-self:flex-end; padding-bottom:0.5rem;"><label class="checkbox-inline"><input type="checkbox" id="qa-fora-do-elenco" ${isPastSeason ? 'checked' : ''}> Fora do elenco atual</label></div>
            </div>
            <div class="form-group"><label>Foto (Cole)</label><div class="paste-area" id="qa-paste-jogador">Ctrl+V</div><input type="hidden" id="qa-foto"></div>
            <div class="form-group"><label>Observação</label><textarea id="qa-observacao" rows="3"></textarea></div>
        `;
    }
    miniModal.innerHTML = `
        <div class="quick-add-dialog" style="background:white; border-radius:12px; width:100%; max-width:520px; max-height:90vh; display:flex; flex-direction:column; box-shadow:0 20px 60px rgba(0,0,0,0.3); overflow:hidden;">
            <div class="block-header" style="flex-shrink:0;">
                <span>Cadastrar Novo ${name}</span>
                <button type="button" onclick="window._quickAddCallback = null; document.getElementById('quick-add-modal')?.remove()" style="background:none; border:none; cursor:pointer; font-size:1.1rem; color:white;"><i class="fas fa-times"></i></button>
            </div>
            <div class="p-4" style="overflow-y:auto; flex:1;">
                ${formHtml}
                <div class="flex-end" style="margin-top:2rem;">
                    <button type="button" class="btn-primary" onclick="saveQuickAdd('${type}', '${targetInputId || ''}')">Salvar e Continuar</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(miniModal);
    if(type === 'estadios') {
        setupPasteHandler('qa-paste-estadio', 'qa-foto');
        setupAutocomplete('qa-mandante', 'adversarios', 'clube', null, null, false);
    }
    if(type === 'adversarios') setupPasteHandler('qa-paste-adversario', 'qa-escudo');
    if(type === 'arbitros') setupPasteHandler('qa-paste-arbitro', 'qa-foto');
    if(type === 'jogadores') setupPasteHandler('qa-paste-jogador', 'qa-foto');
};

window.saveQuickAdd = async (type, targetInputId) => {
    if (!requireAdmin('Apenas o administrador pode cadastrar informações.')) return;

    const modal = document.getElementById('quick-add-modal');
    const invalid = [...modal.querySelectorAll('[required]')].find(field => !field.value.trim());
    if (invalid) {
        invalid.focus();
        showToast('Preencha todos os campos obrigatórios.', 'error');
        return;
    }

    let item = { id: Date.now() };
    if (type === 'adversarios') {
        const clubeNome = document.getElementById('qa-clube').value.trim();
        const existe = state.adversarios.some(adv => adv.clube.trim().toLowerCase() === clubeNome.toLowerCase());
        if (existe) {
            showToast(`O clube "${clubeNome}" Já está cadastrado.`, 'error');
            return;
        }
        item.clube = clubeNome;
        item.estado = document.getElementById('qa-estado').value;
        item.pais = document.getElementById('qa-pais').value;
        item.escudo = document.getElementById('qa-escudo').value || 'https://via.placeholder.com/32';
    }
    else if(type === 'competicoes') { item.campeonato = document.getElementById('qa-campeonato').value; item.tipo = document.getElementById('qa-tipo').value; }
    else if(type === 'estadios') { item.nome = document.getElementById('qa-nome').value; item.estado = document.getElementById('qa-estado').value; item.pais = document.getElementById('qa-pais').value; item.mandante = document.getElementById('qa-mandante').value; item.foto = document.getElementById('qa-foto').value || 'https://via.placeholder.com/40'; }
    else if(type === 'arbitros') { item.nome = document.getElementById('qa-nome').value; item.federacao = document.getElementById('qa-federacao').value || 'Brasil'; item.foto = document.getElementById('qa-foto').value || 'https://via.placeholder.com/40'; }
    else if(type === 'jogadores') { 
        item.nome_guerra = document.getElementById('qa-nome-guerra').value; 
        item.nome_completo = document.getElementById('qa-nome-completo').value; 
        item.posicao = document.getElementById('qa-pos').value; 
        item.temporada = document.getElementById('qa-temporada').value; 
        item.nascimento = document.getElementById('qa-nascimento').value || ''; 
        item.nacionalidade = document.getElementById('qa-nacionalidade').value || 'Brasil'; 
        item.numero = document.getElementById('qa-numero').value || ''; 
        item.observacao = document.getElementById('qa-observacao').value || '';
        item.foraDoElenco = document.getElementById('qa-fora-do-elenco').checked; 
        item.foto = document.getElementById('qa-foto').value || 'https://via.placeholder.com/40'; 
        const samePlayer = state.jogadores.find(p =>
            p.nome_completo?.trim().toLowerCase() === item.nome_completo?.trim().toLowerCase()
            && p.nascimento === item.nascimento
        );
        item.id_jogador = samePlayer?.id_jogador || item.id;
    }
    try {
        await saveData(type, [item]);
    } catch (_) {
        // saveData já mostra a mensagem retornada pelo servidor.
        return;
    }
    state[type].push(item);
    markTableDataChanged(type);
    const inp = targetInputId ? document.getElementById(targetInputId) : null;
    if(inp) { 
        inp.value = item.campeonato || item.nome || item.clube || item.nome_guerra; 
        if (type === 'jogadores') inp.dataset.jogadorId = String(item.id);
        inp.dispatchEvent(new Event('input'));
        inp.dispatchEvent(new Event('change')); 
        if (type === 'arbitros' && ['game-arbitro', 'game-assistente1', 'game-assistente2', 'game-var'].includes(targetInputId)) {
            updateRefereeInfo();
        }
    }
    document.getElementById('quick-add-modal')?.remove();
    const callback = window._quickAddCallback;
    window._quickAddCallback = null;
    if (typeof callback === 'function') callback(item);
};

const findRegisteredReferee = (rawName) => {
    const name = String(rawName || '').trim();
    if (!name || name === 'N/I') return null;
    return state.arbitros.find(a => a.nome === name)
        || state.arbitros.find(a => normalizeString(a.nome) === normalizeString(name))
        || null;
};

const updateRefereeInfo = () => {
    const fields = [
        { nameId: 'game-arbitro', imgId: 'img-game-arbitro' },
        { nameId: 'game-assistente1', imgId: 'img-game-assistente1' },
        { nameId: 'game-assistente2', imgId: 'img-game-assistente2' },
        { nameId: 'game-var', imgId: 'img-game-var' }
    ];

    fields.forEach(f => {
        const input = document.getElementById(f.nameId);
        const img = document.getElementById(f.imgId);
        if (!input || !img) return;

        const name = input.value || '';
        if (!name || name === 'N/I') {
            img.src = DEFAULT_REF_PHOTO;
            delete input.dataset.arbitroId;
            if (f.nameId === 'game-arbitro') {
                const fed = document.getElementById('game-arbitro-federacao');
                if (fed) fed.value = '';
            }
            return;
        }

        const arb = findRegisteredReferee(name);
        if (!arb) {
            img.src = DEFAULT_REF_PHOTO;
            delete input.dataset.arbitroId;
            return;
        }

        // Garante o nome exato do cadastro (mesmo padrão de clube/estádio).
        if (input.value !== arb.nome) input.value = arb.nome;
        input.dataset.arbitroId = String(arb.id);
        if (f.nameId === 'game-arbitro') {
            const fed = document.getElementById('game-arbitro-federacao');
            if (fed) fed.value = arb.federacao || '';
        }

        const cached = isUsableMediaSrc(arb.foto) ? arb.foto : '';
        img.src = cached || DEFAULT_REF_PHOTO;

        // Com formulário aberto a mídia não recarrega sozinha — busca a foto do cadastro.
        if (arb.id != null && window.EstatleticoSync?.MEDIA_COLUMN?.arbitros) {
            const expectedName = arb.nome;
            void requestMedia('arbitros', arb.id).then(photo => {
                if (!input.isConnected || normalizeString(input.value) !== normalizeString(expectedName)) return;
                if (!isUsableMediaSrc(photo)) return;
                img.src = photo;
            }).catch(error => console.warn('Não foi possível carregar a foto do árbitro.', error));
        }
    });
};

const showGameCsvMissingPopup = (missing) => {
    if (!missing?.length) return;
    const lines = missing.map(item => `• ${item.campo}: ${item.valor}`).join('\n');
    alert(
        'Alguns dados do CSV não foram encontrados no cadastro e não foram preenchidos.\n'
        + 'Você pode completar manualmente nas próximas telas.\n\n'
        + lines
    );
};

const setFormattedPublicoInput = (value) => {
    const input = document.getElementById('game-publico');
    if (!input || value === null || value === undefined || value === '') return;
    input.disabled = false;
    input.parentElement?.classList.remove('disabled');
    const ni = document.getElementById('game-pub-ni');
    if (ni) ni.checked = false;
    input.value = formatPublico(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

const setFormattedRendaInput = (value) => {
    const input = document.getElementById('game-renda');
    if (!input || value === null || value === undefined || value === '') return;
    input.disabled = false;
    input.parentElement?.classList.remove('disabled');
    const ni = document.getElementById('game-ren-ni');
    if (ni) ni.checked = false;
    input.value = formatRenda(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

const applyCsvTeamsToForm = (match) => {
    if (match.mandanteResolved) {
        const casaInp = document.getElementById('game-casa');
        casaInp.value = match.mandanteResolved;
        if (match.mandanteId != null) casaInp.dataset.adversarioId = String(match.mandanteId);
        else delete casaInp.dataset.adversarioId;
        updateGameClubCrest('game-casa');
    }
    if (match.visitanteResolved) {
        const foraInp = document.getElementById('game-fora');
        foraInp.value = match.visitanteResolved;
        if (match.visitanteId != null) foraInp.dataset.adversarioId = String(match.visitanteId);
        else delete foraInp.dataset.adversarioId;
        updateGameClubCrest('game-fora');
    }
};

const CSV_ALIASES_STORAGE_KEY = 'estatletico_csv_aliases_v1';
const CSV_ALIAS_CATEGORIES = ['jogadores', 'adversarios', 'estadios', 'arbitros', 'competicoes', 'tecnicosAtletico', 'tecnicosAdversarios'];

const createEmptyCsvAliases = () => Object.fromEntries(CSV_ALIAS_CATEGORIES.map(cat => [cat, {}]));

const normalizeCsvAliasKey = (value) => (
    typeof normalizeImportText === 'function'
        ? normalizeImportText(value)
        : String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ')
);

const loadCsvAliases = () => {
    const empty = createEmptyCsvAliases();
    try {
        const raw = localStorage.getItem(CSV_ALIASES_STORAGE_KEY);
        if (!raw) return empty;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return empty;
        CSV_ALIAS_CATEGORIES.forEach(cat => {
            if (parsed[cat] && typeof parsed[cat] === 'object') {
                empty[cat] = { ...parsed[cat] };
            }
        });
    } catch (_) {
        // Ignora localStorage corrompido e inicia limpo.
    }
    return empty;
};

const getCsvAliases = () => {
    if (!state.csvImportAliases) {
        state.csvImportAliases = loadCsvAliases();
    }
    return state.csvImportAliases;
};

const saveCsvAlias = (category, rawValue, canonicalValue) => {
    if (!CSV_ALIAS_CATEGORIES.includes(category)) return false;
    const key = normalizeCsvAliasKey(rawValue);
    const target = String(canonicalValue || '').trim();
    if (!key || !target) return false;
    const aliases = getCsvAliases();
    aliases[category][key] = target;
    try {
        localStorage.setItem(CSV_ALIASES_STORAGE_KEY, JSON.stringify(aliases));
    } catch (_) {
        // Segue funcionando em memória se o storage estiver indisponível.
    }
    return true;
};

const CSV_MISSING_FIELD_META = {
    'Campeonato': { block: 1, category: 'competicoes', quickAddType: 'competicoes', label: 'Campeonato' },
    'Estádio': { block: 1, category: 'estadios', quickAddType: 'estadios', label: 'Estádio' },
    'Adversário': { block: 1, category: 'adversarios', quickAddType: 'adversarios', label: 'Adversário' },
    'Mandante': { block: 1, category: 'adversarios', quickAddType: 'adversarios', label: 'Mandante' },
    'Visitante': { block: 1, category: 'adversarios', quickAddType: 'adversarios', label: 'Visitante' },
    'Árbitro': { block: 2, category: 'arbitros', quickAddType: 'arbitros', label: 'Árbitro' },
    'Técnico do Atlético': { block: 2, category: 'tecnicosAtletico', quickAddType: 'jogadores', defaultPosicao: 'Técnico', label: 'Técnico do Atlético' },
    'Técnico adversário': { block: 2, category: 'tecnicosAdversarios', quickAddType: null, allowDirectUse: true, label: 'Técnico adversário' },
    'Jogador': { block: 5, category: 'jogadores', quickAddType: 'jogadores', label: 'Jogador' },
    'Substituição': { block: 5, category: null, quickAddType: null, label: 'Substituição' }
};

const CSV_BLOCK_MODAL_TITLES = {
    1: 'Dados não identificados — Dados Básicos',
    2: 'Dados não identificados — Arbitragem e Técnicos',
    5: 'Jogadores não identificados na Escalação'
};

const buildGameCsvCatalogs = () => ({
    adversarios: state.adversarios,
    competicoes: state.competicoes,
    estadios: state.estadios,
    arbitros: state.arbitros,
    jogadores: state.jogadores,
    tecnicosAdversarios: state.jogos.map(j => j.tecnicoAdv).filter(Boolean),
    tecnicosAtletico: state.jogos.map(j => j.tecnicoGalo).filter(Boolean),
    aliases: getCsvAliases()
});

const getActiveCsvMissingItems = (resolution = state.currentCsvResolution) => {
    const missing = resolution?.resolved?.missing || [];
    const manuallyResolved = resolution?.manuallyResolved;
    if (!manuallyResolved || !manuallyResolved.size) return missing;
    return missing.filter(item => !manuallyResolved.has(`${item.campo}|${normalizeCsvAliasKey(item.valor)}`));
};

const getCsvMissingItemsForBlock = (missing, blockNum) => (
    (missing || []).filter(item => {
        const meta = CSV_MISSING_FIELD_META[item.campo];
        return meta ? meta.block === blockNum : blockNum === 1;
    })
);

const getCsvLinkCandidates = (category, season = '') => {
    const dedup = (items) => {
        const seen = new Map();
        items.forEach(item => {
            const val = String(item?.value || '').trim();
            if (!val) return;
            const key = normalizeCsvAliasKey(val);
            if (!seen.has(key)) seen.set(key, { value: val, label: item.label || val });
        });
        return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
    };

    if (category === 'competicoes') {
        return dedup((state.competicoes || []).map(c => ({ value: c.campeonato, label: c.campeonato })));
    }
    if (category === 'estadios') {
        return dedup((state.estadios || []).map(e => ({
            value: e.nome,
            label: e.estado ? `${e.nome} (${e.estado})` : e.nome
        })));
    }
    if (category === 'adversarios') {
        return dedup((state.adversarios || []).map(a => ({
            value: a.clube,
            label: a.estado ? `${a.clube} (${a.estado})` : a.clube
        })));
    }
    if (category === 'arbitros') {
        return dedup((state.arbitros || []).map(a => ({
            value: a.nome,
            label: a.federacao ? `${a.nome} (${a.federacao})` : a.nome
        })));
    }
    if (category === 'tecnicosAtletico') {
        const fromGames = (state.jogos || []).map(j => j.tecnicoGalo).filter(Boolean).map(n => ({ value: n, label: n }));
        const fromRoster = (state.jogadores || [])
            .filter(p => p.posicao === 'Técnico' && p.nome_guerra)
            .map(p => ({ value: p.nome_guerra, label: p.nome_guerra }));
        return dedup([...fromGames, ...fromRoster]);
    }
    if (category === 'tecnicosAdversarios') {
        return dedup((state.jogos || []).map(j => j.tecnicoAdv).filter(Boolean).map(n => ({ value: n, label: n })));
    }
    if (category === 'jogadores') {
        const seasonStr = String(season || document.getElementById('game-temporada')?.value || '').trim();
        return dedup(
            (state.jogadores || [])
                .filter(p => (!seasonStr || String(p.temporada || '').trim() === seasonStr) && p.posicao !== 'Técnico')
                .map(p => ({
                    value: p.nome_guerra,
                    label: p.posicao ? `${p.nome_guerra} (${p.posicao})` : p.nome_guerra
                }))
        );
    }
    return [];
};

const getSkippedPlayerRoleHint = (resolution, playerName) => {
    const skipped = resolution?.resolved?.skippedPlayers || [];
    const target = normalizeCsvAliasKey(playerName);
    const entry = skipped.find(p => normalizeCsvAliasKey(p.jogador) === target);
    if (!entry) return '';
    if (entry.titular === false) {
        return entry.substituido ? 'Reserva • Substituído' : 'Reserva';
    }
    return entry.substituido ? 'Titular • Substituído' : 'Titular';
};

const captureLineupRowEdits = () => {
    const lineupBody = document.getElementById('lineup-galo-body');
    if (!lineupBody) return { byKey: new Map(), extras: [], totalGs: 0 };

    const byKey = new Map();
    const rows = [];
    let totalGs = 0;

    Array.from(lineupBody.querySelectorAll('tr')).forEach(r => {
        const playerInput = r.querySelector('.line-player-inp');
        const jogador = playerInput?.value?.trim() || '';
        if (!jogador) return;
        const idJogador = playerInput?.dataset.idJogador || '';
        const jogadorId = playerInput?.dataset.jogadorId || '';
        const gsInps = r.querySelectorAll('.gs-inp');
        const gsCount = gsInps.length > 0 ? (Number.parseInt(gsInps[0].value, 10) || 0) : 0;
        totalGs += gsCount;

        const snapshot = {
            jogador,
            jogadorId: jogadorId || undefined,
            idJogador: idJogador || null,
            posicao: r.querySelector('.pos-inp')?.value || '',
            foto: r.querySelector('img')?.src || DEFAULT_PLAYER_PHOTO,
            golsCount: Number.parseInt(r.querySelector('.goals-inp')?.value, 10) || 0,
            golsMin: Array.from(r.querySelectorAll('.min-g-inp')).map(i => i.value),
            golsTempo: Array.from(r.querySelectorAll('.tempo-g-sel')).map(i => i.value),
            gsCount,
            gsMin: Array.from(r.querySelectorAll('.min-gs-inp')).map(i => i.value),
            gsTempo: Array.from(r.querySelectorAll('.tempo-gs-sel')).map(i => i.value),
            titular: r.querySelector('.titular-ck')?.checked || false,
            substituido: r.querySelector('.sub-ck')?.checked || false
        };
        rows.push(snapshot);
        if (idJogador) byKey.set(`global:${idJogador}`, snapshot);
        if (jogadorId) byKey.set(`reg:${jogadorId}`, snapshot);
        byKey.set(`name:${normalizeCsvAliasKey(jogador)}`, snapshot);
    });

    return { byKey, rows, totalGs };
};

const mergeResolvedPlayersIntoLineupTable = (resolved) => {
    const lineupBody = document.getElementById('lineup-galo-body');
    if (!lineupBody) return;

    const captured = captureLineupRowEdits();
    const matchedSnapshots = new Set();
    const season = document.getElementById('game-temporada')?.value?.trim() || resolved.match?.temporada || '';
    const targetCount = (Number.parseInt(season, 10) || 0) <= 2019 ? 14 : 16;

    const mergedLineup = (resolved.players || []).map(item => {
        const existing = (item.idJogador && captured.byKey.get(`global:${item.idJogador}`))
            || (item.id && captured.byKey.get(`reg:${item.id}`))
            || captured.byKey.get(`name:${normalizeCsvAliasKey(item.jogador)}`)
            || null;
        if (existing) matchedSnapshots.add(existing);

        return {
            jogador: item.jogador,
            jogadorId: item.id,
            idJogador: item.idJogador,
            posicao: item.posicao,
            titular: existing ? existing.titular : item.titular,
            substituido: existing ? existing.substituido : Boolean(item.substituido),
            golsCount: existing ? existing.golsCount : (item.golsCount || 0),
            golsMin: existing?.golsMin || [],
            golsTempo: existing?.golsTempo || [],
            gsCount: existing ? existing.gsCount : 0,
            gsMin: existing?.gsMin || [],
            gsTempo: existing?.gsTempo || [],
            foto: item.player?.foto || existing?.foto || DEFAULT_PLAYER_PHOTO
        };
    });

    // Preserva eventuais jogadores adicionados manualmente que não vieram no CSV.
    captured.rows.forEach(row => {
        if (!matchedSnapshots.has(row)) mergedLineup.push(row);
    });

    lineupBody.innerHTML = '';
    const rowsToCreate = Math.max(targetCount, mergedLineup.length);
    for (let i = 0; i < rowsToCreate; i++) {
        addLineupRow('galo', mergedLineup[i] || null);
        if (!mergedLineup[i]) {
            const row = lineupBody.lastElementChild;
            const titular = row?.querySelector('.titular-ck');
            if (titular) titular.checked = false;
        }
    }

    if (!resolved.match?.hasExplicitSubstitutions) {
        syncLineupSubstitutionsFromEntries();
    }
    if (captured.totalGs === 0) {
        syncFirstLineupGoalsConceded();
    }
};

const syncResolvedCsvSectionToForm = (blockNum = null) => {
    const resolution = state.currentCsvResolution;
    if (!resolution?.parsed) return null;

    const resolved = resolveGameCsvAgainstCatalogs(resolution.parsed, buildGameCsvCatalogs());
    resolution.resolved = resolved;
    const match = resolved.match || {};

    if (blockNum === null || blockNum === 1) {
        if (match.campeonatoResolved) {
            const campInp = document.getElementById('game-campeonato');
            if (campInp) campInp.value = match.campeonatoResolved;
        }
        if (match.estadioResolved) {
            const estInp = document.getElementById('game-estadio');
            if (estInp) {
                estInp.value = match.estadioResolved;
                if (match.estadioId != null) estInp.dataset.estadioId = String(match.estadioId);
                if (match.estadioEstado !== undefined) {
                    const estUf = document.getElementById('game-estadio-estado');
                    if (estUf) estUf.value = match.estadioEstado || '';
                }
                if (match.estadioPais !== undefined) {
                    const estPais = document.getElementById('game-estadio-pais');
                    if (estPais) estPais.value = match.estadioPais || '';
                }
                updateGameStadiumPhoto();
            }
        }
        state.csvImportTeamsLocked = Boolean(match.mandanteResolved || match.visitanteResolved);
        applyCsvTeamsToForm(match);
    }

    if (blockNum === null || blockNum === 2) {
        if (match.arbitroResolved) {
            const arb = document.getElementById('game-arbitro');
            const arbNi = document.getElementById('game-arb-ni');
            if (arbNi && arb) {
                arbNi.checked = false;
                arb.disabled = false;
                arb.parentElement?.classList.remove('disabled');
            }
            if (arb) {
                arb.value = match.arbitroResolved;
                if (match.arbitroId != null) arb.dataset.arbitroId = String(match.arbitroId);
            }
            if (match.arbitroFederacao) {
                const fed = document.getElementById('game-arbitro-federacao');
                if (fed) fed.value = match.arbitroFederacao;
            }
            updateRefereeInfo();
        }
        if (resolved.tecnicoAtletico) {
            const tecGalo = document.getElementById('game-tecnico-galo');
            if (tecGalo) tecGalo.value = resolved.tecnicoAtletico;
        }
        if (resolved.tecnicoAdversario) {
            const tecAdv = document.getElementById('game-tecnico-adv');
            if (tecAdv) tecAdv.value = resolved.tecnicoAdversario;
        }
    }

    if (blockNum === null || blockNum === 5) {
        mergeResolvedPlayersIntoLineupTable(resolved);
    }

    renderCsvMissingBanner(getActiveCsvMissingItems(resolution));
    return resolved;
};

const closeCsvMissingResolverModal = () => {
    document.getElementById('csv-missing-resolver-modal')?.remove();
};

const openCsvMissingResolverModal = (blockNum = null) => {
    const resolution = state.currentCsvResolution;
    if (!resolution?.resolved) return;

    const allPending = getActiveCsvMissingItems(resolution);
    const items = blockNum === null ? allPending : getCsvMissingItemsForBlock(allPending, blockNum);
    closeCsvMissingResolverModal();
    if (!items.length) return;

    const season = document.getElementById('game-temporada')?.value?.trim() || resolution.resolved.match?.temporada || '';
    const titleBase = blockNum !== null
        ? (CSV_BLOCK_MODAL_TITLES[blockNum] || 'Dados não identificados no CSV')
        : 'Itens não identificados no CSV';

    const modal = document.createElement('div');
    modal.id = 'csv-missing-resolver-modal';
    modal.className = 'modal-overlay csv-resolver-overlay';

    const rowsHtml = items.map((item, idx) => {
        const meta = CSV_MISSING_FIELD_META[item.campo] || { block: blockNum || 1, category: null, quickAddType: null, label: item.campo };
        const roleHint = item.campo === 'Jogador' ? getSkippedPlayerRoleHint(resolution, item.valor) : '';
        const candidates = meta.category ? getCsvLinkCandidates(meta.category, season) : [];
        const hasCandidates = candidates.length > 0;
        const linkPlaceholder = meta.category === 'jogadores' && season
            ? `Vincular a jogador de ${season}...`
            : 'Vincular a cadastro existente...';

        const linkControl = meta.category
            ? `
                <div class="csv-resolver-link-group">
                    <div class="csv-link-picker">
                        <input type="text" class="csv-link-input" data-row-idx="${idx}" placeholder="${escapeCadastroOption(hasCandidates ? linkPlaceholder : 'Nenhum cadastrado para vincular')}" autocomplete="off" ${hasCandidates ? '' : 'disabled'}>
                        <div class="csv-link-dropdown hidden" data-row-idx="${idx}"></div>
                    </div>
                    <button type="button" class="btn-primary csv-resolver-btn csv-btn-link" data-row-idx="${idx}" disabled>
                        <i class="fas fa-link"></i> Vincular
                    </button>
                </div>
            `
            : '';

        const registerBtn = meta.quickAddType
            ? `<button type="button" class="btn-secondary csv-resolver-btn csv-btn-register" data-row-idx="${idx}"><i class="fas fa-plus"></i> Cadastrar</button>`
            : meta.allowDirectUse
                ? `<button type="button" class="btn-secondary csv-resolver-btn csv-btn-use-direct" data-row-idx="${idx}"><i class="fas fa-check"></i> Usar este nome</button>`
                : '';

        return `
            <div class="csv-resolver-row" data-row-idx="${idx}">
                <div class="csv-resolver-item-info">
                    <span class="csv-resolver-campo">${escapeCadastroOption(meta.label)}</span>
                    <strong class="csv-resolver-valor">${escapeCadastroOption(item.valor)}</strong>
                    ${roleHint ? `<span class="csv-resolver-role">${escapeCadastroOption(roleHint)}</span>` : ''}
                </div>
                <div class="csv-resolver-actions">
                    ${linkControl}
                    ${registerBtn}
                </div>
            </div>
        `;
    }).join('');

    modal.innerHTML = `
        <div class="csv-resolver-dialog" role="dialog" aria-modal="true" aria-labelledby="csv-resolver-title">
            <div class="csv-resolver-header">
                <div>
                    <h3 id="csv-resolver-title"><i class="fas fa-exclamation-triangle"></i> ${escapeCadastroOption(titleBase)} (${items.length})</h3>
                    <p>Vincule a um registro já cadastrado (salvo automaticamente para próximos CSVs) ou cadastre agora.</p>
                </div>
                <button type="button" class="csv-resolver-close" id="btn-csv-resolver-x" aria-label="Fechar">&times;</button>
            </div>
            <div class="csv-resolver-body">
                ${rowsHtml}
            </div>
            <div class="csv-resolver-footer">
                <button type="button" class="btn-secondary" id="btn-csv-resolver-dismiss">Continuar sem resolver restantes</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const reopenOrClose = (resolvedMessage) => {
        syncResolvedCsvSectionToForm(blockNum);
        const remainingAll = getActiveCsvMissingItems(state.currentCsvResolution);
        const remainingForModal = blockNum === null
            ? remainingAll
            : getCsvMissingItemsForBlock(remainingAll, blockNum);
        if (resolvedMessage) showToast(resolvedMessage, 'success');
        if (remainingForModal.length > 0) {
            openCsvMissingResolverModal(blockNum);
        } else {
            closeCsvMissingResolverModal();
            showToast('Todos os itens desta etapa foram resolvidos!', 'success');
        }
    };

    items.forEach((item, idx) => {
        const meta = CSV_MISSING_FIELD_META[item.campo] || {};
        const rowEl = modal.querySelector(`.csv-resolver-row[data-row-idx="${idx}"]`);
        if (!rowEl) return;

        if (meta.category) {
            const candidates = getCsvLinkCandidates(meta.category, season);
            const inputEl = rowEl.querySelector('.csv-link-input');
            const dropdownEl = rowEl.querySelector('.csv-link-dropdown');
            const linkBtn = rowEl.querySelector('.csv-btn-link');
            let selectedCanonical = '';

            const renderDropdown = (query = '') => {
                if (!dropdownEl) return;
                const normQuery = normalizeCsvAliasKey(query);
                const filtered = normQuery
                    ? candidates.filter(c => normalizeCsvAliasKey(c.label).includes(normQuery) || normalizeCsvAliasKey(c.value).includes(normQuery))
                    : candidates;
                const slice = filtered.slice(0, 40);
                if (!slice.length) {
                    dropdownEl.innerHTML = '<div class="csv-link-empty">Nenhum cadastro encontrado</div>';
                } else {
                    dropdownEl.innerHTML = slice.map(c =>
                        `<button type="button" class="csv-link-option" data-value="${escapeCadastroOption(c.value)}">${escapeCadastroOption(c.label)}</button>`
                    ).join('');
                    dropdownEl.querySelectorAll('.csv-link-option').forEach(optBtn => {
                        optBtn.addEventListener('mousedown', (ev) => {
                            ev.preventDefault();
                            selectedCanonical = optBtn.dataset.value || '';
                            if (inputEl) inputEl.value = selectedCanonical;
                            if (linkBtn) linkBtn.disabled = !selectedCanonical;
                            dropdownEl.classList.add('hidden');
                        });
                    });
                }
                dropdownEl.classList.remove('hidden');
            };

            const resolveTypedCandidate = (val) => {
                const norm = normalizeCsvAliasKey(val);
                if (!norm) return '';
                const exact = candidates.find(c => normalizeCsvAliasKey(c.value) === norm || normalizeCsvAliasKey(c.label) === norm);
                return exact ? exact.value : '';
            };

            inputEl?.addEventListener('focus', () => renderDropdown(inputEl.value));
            inputEl?.addEventListener('input', () => {
                selectedCanonical = resolveTypedCandidate(inputEl.value);
                if (linkBtn) linkBtn.disabled = !selectedCanonical;
                renderDropdown(inputEl.value);
            });
            inputEl?.addEventListener('blur', () => {
                setTimeout(() => dropdownEl?.classList.add('hidden'), 150);
            });
            inputEl?.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    if (!selectedCanonical) {
                        const firstOpt = dropdownEl?.querySelector('.csv-link-option');
                        if (firstOpt) {
                            selectedCanonical = firstOpt.dataset.value || '';
                            inputEl.value = selectedCanonical;
                            if (linkBtn) linkBtn.disabled = !selectedCanonical;
                        }
                    }
                    if (selectedCanonical) linkBtn?.click();
                }
            });

            linkBtn?.addEventListener('click', () => {
                const target = selectedCanonical || resolveTypedCandidate(inputEl?.value || '');
                if (!target) {
                    showToast('Selecione um registro existente na lista para vincular.', 'error');
                    return;
                }
                saveCsvAlias(meta.category, item.valor, target);
                reopenOrClose(`Vínculo salvo: "${item.valor}" → "${target}"`);
            });
        }

        const registerBtn = rowEl.querySelector('.csv-btn-register');
        registerBtn?.addEventListener('click', () => {
            openQuickAddModal(meta.quickAddType, item.valor, null, {
                temporada: season,
                defaultPosicao: meta.defaultPosicao || '',
                onSaved: (createdItem) => {
                    const savedName = createdItem.campeonato || createdItem.nome || createdItem.clube || createdItem.nome_guerra || '';
                    if (meta.category && savedName && normalizeCsvAliasKey(savedName) !== normalizeCsvAliasKey(item.valor)) {
                        saveCsvAlias(meta.category, item.valor, savedName);
                    }
                    reopenOrClose(`${meta.label} "${savedName || item.valor}" cadastrado e aplicado!`);
                }
            });
        });

        const useDirectBtn = rowEl.querySelector('.csv-btn-use-direct');
        useDirectBtn?.addEventListener('click', () => {
            if (item.campo === 'Técnico adversário') {
                const tecAdv = document.getElementById('game-tecnico-adv');
                if (tecAdv) tecAdv.value = item.valor;
            }
            if (state.currentCsvResolution) {
                state.currentCsvResolution.manuallyResolved.add(`${item.campo}|${normalizeCsvAliasKey(item.valor)}`);
            }
            reopenOrClose(`"${item.valor}" aplicado ao jogo.`);
        });
    });

    document.getElementById('btn-csv-resolver-x')?.addEventListener('click', closeCsvMissingResolverModal);
    document.getElementById('btn-csv-resolver-dismiss')?.addEventListener('click', closeCsvMissingResolverModal);
};

const maybePromptCsvMissingForBlock = (blockNum) => {
    const resolution = state.currentCsvResolution;
    if (!resolution?.resolved || state.editingJogoId) return false;
    if (resolution.promptedBlocks.has(blockNum)) return false;

    const pendingForBlock = getCsvMissingItemsForBlock(getActiveCsvMissingItems(resolution), blockNum);
    if (!pendingForBlock.length) return false;

    resolution.promptedBlocks.add(blockNum);
    openCsvMissingResolverModal(blockNum);
    return true;
};

const formatBatchGameShortLabel = (parsedGame) => {
    const match = parsedGame?.match || {};
    const dateParts = String(match.data || '').split('/');
    const shortDate = dateParts.length >= 2 ? `${dateParts[0]}/${dateParts[1]}` : (match.data || match.dataIso || 'Sem data');
    const home = match.mandante || (match.mandoResolved === 'casa' ? 'Atlético' : match.adversario || '?');
    const away = match.visitante || (match.mandoResolved === 'fora' ? 'Atlético' : match.adversario || '?');
    const score = `${match.golsMandante ?? 0}x${match.golsVisitante ?? 0}`;
    return `${shortDate} • ${home} ${score} ${away}`;
};

const formatBatchGameFullLabel = (parsedGame) => {
    const match = parsedGame?.match || {};
    const home = match.mandante || (match.mandoResolved === 'casa' ? 'Atlético' : match.adversario || '?');
    const away = match.visitante || (match.mandoResolved === 'fora' ? 'Atlético' : match.adversario || '?');
    const parts = [
        match.data || match.dataIso || 'Sem data',
        match.campeonato || null,
        `${home} ${match.golsMandante ?? 0} x ${match.golsVisitante ?? 0} ${away}`,
        match.estadio || null
    ].filter(Boolean);
    return parts.join(' • ');
};

const getCsvBatchStats = (batch) => {
    const items = batch?.items || [];
    const total = items.length;
    const saved = items.filter(item => item.status === 'saved').length;
    const skipped = items.filter(item => item.status === 'skipped').length;
    const pending = items.filter(item => item.status === 'pending').length;
    const percent = total > 0 ? Math.round((saved / total) * 100) : 0;
    return { total, saved, skipped, pending, percent };
};

const findNextPendingBatchIndex = (batch, fromIndex = -1) => {
    const items = batch?.items || [];
    if (!items.length) return -1;
    for (let i = fromIndex + 1; i < items.length; i++) {
        if (items[i].status === 'pending') return i;
    }
    for (let i = 0; i < Math.min(fromIndex, items.length); i++) {
        if (items[i].status === 'pending') return i;
    }
    return -1;
};

const findBatchGameExistingDate = (parsedGame, savedGameId = null) => {
    const dataIso = parsedGame?.match?.dataIso;
    if (!dataIso) return false;
    return (state.jogos || []).some(j =>
        j.data === dataIso && (savedGameId == null || String(j.id) !== String(savedGameId))
    );
};

const renderCsvMissingBanner = (missing) => {
    const banner = document.getElementById('csv-missing-banner');
    if (!banner) return;
    if (!missing?.length) {
        banner.classList.add('hidden');
        banner.innerHTML = '';
        return;
    }

    const itemsHtml = missing.map(item =>
        `<span class="csv-missing-chip"><strong>${escapeCadastroOption(item.campo)}:</strong> ${escapeCadastroOption(item.valor)}</span>`
    ).join('');
    const resolveBtn = state.currentCsvResolution
        ? '<button type="button" class="btn-primary csv-missing-revalidate" id="btn-csv-open-resolver"><i class="fas fa-link"></i> Resolver / Vincular</button>'
        : '';
    const revalidateBtn = state.csvImportBatch
        ? '<button type="button" class="btn-secondary csv-missing-revalidate" id="btn-csv-revalidate"><i class="fas fa-sync-alt"></i> Revalidar</button>'
        : '';

    banner.innerHTML = `
        <div class="csv-missing-header">
            <div class="csv-missing-title">
                <i class="fas fa-exclamation-triangle"></i>
                <span>Dados do CSV não encontrados no cadastro (${missing.length}) — não foram forçados, vincule ou cadastre:</span>
            </div>
            <div class="csv-missing-actions">
                ${resolveBtn}
                ${revalidateBtn}
                <button type="button" class="csv-missing-close" id="btn-csv-missing-close" aria-label="Ocultar aviso">&times;</button>
            </div>
        </div>
        <div class="csv-missing-chips">${itemsHtml}</div>
    `;
    banner.classList.remove('hidden');

    document.getElementById('btn-csv-missing-close')?.addEventListener('click', () => {
        banner.classList.add('hidden');
    });
    document.getElementById('btn-csv-open-resolver')?.addEventListener('click', () => {
        openCsvMissingResolverModal(null);
    });
    document.getElementById('btn-csv-revalidate')?.addEventListener('click', () => {
        if (!state.csvImportBatch) return;
        loadBatchGameAtIndex(state.csvImportBatch.currentIndex);
    });
};

const renderCsvBatchSlicer = () => {
    const slicer = document.getElementById('csv-batch-slicer');
    if (!slicer) return;

    const batch = state.csvImportBatch;
    if (!batch || !batch.items?.length || state.editingJogoId) {
        slicer.classList.add('hidden');
        slicer.innerHTML = '';
        return;
    }

    const stats = getCsvBatchStats(batch);
    const currentItem = batch.items[batch.currentIndex] || batch.items[0];
    const hasExistingDate = currentItem && currentItem.status !== 'saved'
        && findBatchGameExistingDate(currentItem.parsed, currentItem.savedGameId);

    const pillsHtml = batch.items.map((item, idx) => {
        const classes = ['csv-batch-pill'];
        if (idx === batch.currentIndex) classes.push('is-active');
        if (item.status === 'saved') classes.push('is-saved');
        else if (item.status === 'skipped') classes.push('is-skipped');
        else if (findBatchGameExistingDate(item.parsed, item.savedGameId)) classes.push('has-existing');

        const statusIcon = item.status === 'saved'
            ? '<i class="fas fa-check"></i>'
            : item.status === 'skipped'
                ? '<i class="fas fa-forward"></i>'
                : `<span class="csv-pill-num">#${idx + 1}</span>`;
        const shortLabel = escapeCadastroOption(formatBatchGameShortLabel(item.parsed));
        const fullTitle = escapeCadastroOption(formatBatchGameFullLabel(item.parsed));

        return `<button type="button" class="${classes.join(' ')}" data-batch-index="${idx}" title="${fullTitle}">${statusIcon}<span>${shortLabel}</span></button>`;
    }).join('');

    const statusBadge = currentItem?.status === 'saved'
        ? '<span class="csv-slicer-badge is-saved">Inserido neste lote</span>'
        : hasExistingDate
            ? '<span class="csv-slicer-badge is-warning"><i class="fas fa-calendar-check"></i> Já existe jogo nesta data</span>'
            : '';

    slicer.innerHTML = `
        <div class="csv-slicer-top">
            <div class="csv-slicer-meta">
                <div class="csv-slicer-heading">
                    <span class="csv-slicer-title"><i class="fas fa-layer-group"></i> Lote CSV: Jogo ${batch.currentIndex + 1} de ${stats.total}</span>
                    <span class="csv-slicer-badge is-saved"><i class="fas fa-check-circle"></i> ${stats.saved} inserido(s)</span>
                    <span class="csv-slicer-badge is-pending">${stats.pending} restante(s)</span>
                    ${stats.skipped ? `<span class="csv-slicer-badge is-skipped">${stats.skipped} pulado(s)</span>` : ''}
                    ${batch.ignoredExistingCount ? `<span class="csv-slicer-badge is-skipped" title="Jogos já cadastrados ignorados automaticamente (data, campeonato, adversário e escalação)"><i class="fas fa-check-double"></i> ${batch.ignoredExistingCount} já cadastrado(s) ignorado(s)</span>` : ''}
                    <span class="csv-slicer-percent">${stats.percent}%</span>
                </div>
                <div class="csv-slicer-current">
                    <span>${escapeCadastroOption(formatBatchGameFullLabel(currentItem.parsed))}</span>
                    ${statusBadge}
                </div>
            </div>
            <div class="csv-slicer-controls">
                <button type="button" class="btn-secondary csv-slicer-btn" id="btn-batch-prev" ${batch.currentIndex <= 0 ? 'disabled' : ''} title="Jogo anterior"><i class="fas fa-chevron-left"></i> Anterior</button>
                <button type="button" class="btn-secondary csv-slicer-btn" id="btn-batch-skip" title="Pular este jogo e ir para o próximo pendente"><i class="fas fa-forward"></i> Pular</button>
                <button type="button" class="btn-secondary csv-slicer-btn" id="btn-batch-next" ${batch.currentIndex >= stats.total - 1 ? 'disabled' : ''} title="Próximo jogo">Próximo <i class="fas fa-chevron-right"></i></button>
                <button type="button" class="btn-secondary csv-slicer-btn csv-slicer-close" id="btn-batch-close" title="Encerrar lote"><i class="fas fa-times"></i> Encerrar</button>
            </div>
        </div>
        <div class="csv-batch-progress-track" role="progressbar" aria-label="Progresso de jogos inseridos" aria-valuenow="${stats.saved}" aria-valuemin="0" aria-valuemax="${stats.total}">
            <div class="csv-batch-progress-fill" style="width:${stats.percent}%;"></div>
        </div>
        <div class="csv-batch-pills" id="csv-batch-pills">${pillsHtml}</div>
    `;
    slicer.classList.remove('hidden');

    document.getElementById('btn-batch-prev')?.addEventListener('click', () => {
        if (batch.currentIndex > 0) loadBatchGameAtIndex(batch.currentIndex - 1);
    });
    document.getElementById('btn-batch-next')?.addEventListener('click', () => {
        if (batch.currentIndex < batch.items.length - 1) loadBatchGameAtIndex(batch.currentIndex + 1);
    });
    document.getElementById('btn-batch-skip')?.addEventListener('click', () => {
        const item = batch.items[batch.currentIndex];
        if (item && item.status === 'pending') item.status = 'skipped';
        const nextIdx = findNextPendingBatchIndex(batch, batch.currentIndex);
        if (nextIdx !== -1) {
            loadBatchGameAtIndex(nextIdx);
        } else if (batch.currentIndex < batch.items.length - 1) {
            loadBatchGameAtIndex(batch.currentIndex + 1);
        } else {
            renderCsvBatchSlicer();
            showToast('Não há mais jogos pendentes neste lote.', 'info');
        }
    });
    document.getElementById('btn-batch-close')?.addEventListener('click', () => {
        const pendingCount = getCsvBatchStats(batch).pending;
        if (pendingCount > 0 && !confirm(`Ainda há ${pendingCount} jogo(s) pendente(s) no lote. Deseja encerrar o lote?`)) {
            return;
        }
        state.csvImportBatch = null;
        renderCsvBatchSlicer();
        renderCsvMissingBanner([]);
        showToast('Lote CSV encerrado.', 'info');
    });

    slicer.querySelectorAll('.csv-batch-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = Number.parseInt(btn.dataset.batchIndex, 10);
            if (!Number.isNaN(idx)) loadBatchGameAtIndex(idx);
        });
    });

    const activePill = slicer.querySelector('.csv-batch-pill.is-active');
    activePill?.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
};

const loadBatchGameAtIndex = (index, { targetBlock = 1 } = {}) => {
    const batch = state.csvImportBatch;
    if (!batch || !batch.items?.[index]) return;
    batch.currentIndex = index;

    renderNovoJogoPage(null, { preserveBatch: true });

    const textarea = document.getElementById('game-csv-paste');
    if (textarea && batch.rawText) textarea.value = batch.rawText;

    const item = batch.items[index];
    const resolved = resolveGameCsvAgainstCatalogs(item.parsed, buildGameCsvCatalogs());
    state.currentCsvResolution = {
        parsed: item.parsed,
        resolved,
        promptedBlocks: new Set(),
        manuallyResolved: new Set()
    };
    applyResolvedGameCsvToForm(resolved);
    renderCsvBatchSlicer();
    renderCsvMissingBanner(getActiveCsvMissingItems(state.currentCsvResolution));

    const status = document.getElementById('game-csv-status');
    if (status) {
        status.textContent = `Lote CSV: jogo ${index + 1} de ${batch.items.length} carregado (${resolved.players.length} jogador(es) reconhecido(s)`
            + (resolved.missing.length ? `, ${resolved.missing.length} dado(s) sem cadastro` : '')
            + ').';
    }
    nextBlock(targetBlock);
};

const applyResolvedGameCsvToForm = (resolved) => {
    const match = resolved.match || {};
    state.csvImportTeamsLocked = Boolean(match.mandanteResolved || match.visitanteResolved);

    // Não dispara input em temporada aqui: o listener recria a escalação vazia
    // e apagaria os jogadores que acabamos de importar do CSV.
    if (match.temporada) {
        document.getElementById('game-temporada').value = match.temporada;
    }

    if (match.dataIso) {
        document.getElementById('game-data').value = match.dataIso;
        document.getElementById('game-data').dispatchEvent(new Event('change', { bubbles: true }));
    }

    const rodadaInp = document.querySelector('#multi-step-form input[name="rodada"]');
    if (rodadaInp && match.rodada) {
        rodadaInp.value = match.rodada;
    }

    const campInp = document.getElementById('game-campeonato');
    if (campInp) {
        if (match.campeonatoResolved) {
            campInp.value = match.campeonatoResolved;
        } else if (String(match.campeonato || '').trim()) {
            // Não mantém campeonato fixado do jogo anterior quando o CSV trouxe outro não cadastrado.
            campInp.value = '';
        }
    }

    // Preenche o estádio sem disparar change. Casa/Fora vêm do Mando/CSV e
    // são reaplicados no fim para ganhar de qualquer listener do estádio.
    if (match.estadioResolved) {
        const estInp = document.getElementById('game-estadio');
        estInp.value = match.estadioResolved;
        if (match.estadioId != null) estInp.dataset.estadioId = String(match.estadioId);
        if (match.estadioEstado !== undefined) {
            document.getElementById('game-estadio-estado').value = match.estadioEstado || '';
        }
        if (match.estadioPais !== undefined) {
            document.getElementById('game-estadio-pais').value = match.estadioPais || '';
        }
        updateGameStadiumPhoto();
    }

    applyCsvTeamsToForm(match);

    document.getElementById('game-gols-casa').value = match.golsMandante ?? 0;
    document.getElementById('game-gols-fora').value = match.golsVisitante ?? 0;
    document.getElementById('game-gols-casa').dispatchEvent(new Event('input', { bubbles: true }));

    const arb = document.getElementById('game-arbitro');
    const arbNi = document.getElementById('game-arb-ni');
    if (match.arbitroNaoIdentificado) {
        if (arbNi) {
            arbNi.checked = true;
            arbNi.dispatchEvent(new Event('change', { bubbles: true }));
        }
    } else if (match.arbitroResolved) {
        if (arbNi) {
            arbNi.checked = false;
            arb.disabled = false;
            arb.parentElement?.classList.remove('disabled');
        }
        arb.value = match.arbitroResolved;
        if (match.arbitroId != null) arb.dataset.arbitroId = String(match.arbitroId);
        if (match.arbitroFederacao) {
            document.getElementById('game-arbitro-federacao').value = match.arbitroFederacao;
        }
        updateRefereeInfo();
    }

    const pubNi = document.getElementById('game-pub-ni');
    if (match.publicoNaoIdentificado || match.publico === null || match.publico === undefined) {
        if (pubNi) {
            pubNi.checked = true;
            pubNi.dispatchEvent(new Event('change', { bubbles: true }));
        }
    } else {
        setFormattedPublicoInput(match.publico);
    }

    const renNi = document.getElementById('game-ren-ni');
    if (match.rendaNaoIdentificada || match.renda === null || match.renda === undefined) {
        if (renNi) {
            renNi.checked = true;
            renNi.dispatchEvent(new Event('change', { bubbles: true }));
        }
    } else {
        setFormattedRendaInput(match.renda);
    }

    const tecGaloInp = document.getElementById('game-tecnico-galo');
    if (tecGaloInp) {
        if (resolved.tecnicoAtletico) {
            tecGaloInp.value = resolved.tecnicoAtletico;
        } else if (String(match.tecnicoAtletico || '').trim()) {
            tecGaloInp.value = '';
        }
    }
    if (resolved.tecnicoAdversario) {
        document.getElementById('game-tecnico-adv').value = resolved.tecnicoAdversario;
    }

    const season = document.getElementById('game-temporada').value.trim();
    const targetCount = (Number.parseInt(season, 10) || 0) <= 2019 ? 14 : 16;
    const lineupBody = document.getElementById('lineup-galo-body');
    lineupBody.innerHTML = '';

    const lineupData = resolved.players.map(item => ({
        jogador: item.jogador,
        jogadorId: item.id,
        idJogador: item.idJogador,
        posicao: item.posicao,
        titular: item.titular,
        golsCount: item.golsCount || 0,
        gsCount: 0,
        substituido: Boolean(item.substituido),
        foto: item.player?.foto || DEFAULT_PLAYER_PHOTO
    }));

    const rowsToCreate = Math.max(targetCount, lineupData.length);
    for (let i = 0; i < rowsToCreate; i++) {
        addLineupRow('galo', lineupData[i] || null);
        if (!lineupData[i]) {
            const row = lineupBody.lastElementChild;
            const titular = row?.querySelector('.titular-ck');
            if (titular) titular.checked = false;
        }
    }
    if (!match.hasExplicitSubstitutions) {
        syncLineupSubstitutionsFromEntries();
    }
    syncFirstLineupGoalsConceded();

    // Garante Casa/Fora do Mando após foto/listeners do estádio.
    applyCsvTeamsToForm(match);
};

const applyGameCsvImportAndAdvance = () => {
    const parserFn = typeof parseGamesCsv === 'function' ? parseGamesCsv : null;
    if ((!parserFn && typeof parseGameCsv !== 'function') || typeof resolveGameCsvAgainstCatalogs !== 'function') {
        showToast('Módulo de importação CSV não carregado.', 'error');
        return;
    }

    const textarea = document.getElementById('game-csv-paste');
    const status = document.getElementById('game-csv-status');
    const rawText = textarea?.value || '';
    const batchParsed = parserFn
        ? parserFn(rawText)
        : (() => {
            const single = parseGameCsv(rawText);
            return single.ok
                ? { ok: true, format: single.match?.format || 'legacy', games: [single] }
                : { ok: false, error: single.error, games: [] };
        })();

    if (!batchParsed.ok || !batchParsed.games?.length) {
        if (status) status.textContent = batchParsed.error;
        showToast(batchParsed.error, 'error');
        return;
    }

    const catalogs = buildGameCsvCatalogs();
    const { pendingGames, ignoredGames } = typeof filterNewGamesFromCsvBatch === 'function'
        ? filterNewGamesFromCsvBatch(batchParsed.games, state.jogos, catalogs)
        : { pendingGames: batchParsed.games, ignoredGames: [] };

    if (!pendingGames.length) {
        state.csvImportBatch = null;
        state.currentCsvResolution = null;
        renderCsvBatchSlicer();
        renderCsvMissingBanner([]);
        const msg = `Todos os ${ignoredGames.length} jogo(s) deste CSV já estão cadastrados (validados por data, campeonato, adversário e escalação).`;
        if (status) status.textContent = msg;
        showToast(msg, 'info');
        return;
    }

    state.csvImportBatch = {
        rawText,
        format: batchParsed.format,
        currentIndex: 0,
        ignoredExistingCount: ignoredGames.length,
        items: pendingGames.map((parsed, index) => ({
            index,
            parsed,
            status: 'pending',
            savedGameId: null
        }))
    };

    const firstGame = state.csvImportBatch.items[0].parsed;
    const resolved = resolveGameCsvAgainstCatalogs(firstGame, catalogs);
    state.currentCsvResolution = {
        parsed: firstGame,
        resolved,
        promptedBlocks: new Set(),
        manuallyResolved: new Set()
    };
    applyResolvedGameCsvToForm(resolved);
    renderCsvBatchSlicer();
    renderCsvMissingBanner(getActiveCsvMissingItems(state.currentCsvResolution));

    const totalGames = state.csvImportBatch.items.length;
    const ignoredCount = ignoredGames.length;
    const foundPlayers = resolved.players.length;
    const skippedPlayers = resolved.skippedPlayers.length;
    if (status) {
        status.textContent = (ignoredCount ? `${ignoredCount} jogo(s) já cadastrado(s) ignorado(s). ` : '')
            + (totalGames > 1 ? `Lote com ${totalGames} jogo(s) pendente(s) — Jogo 1: ` : 'CSV processado: ')
            + `${foundPlayers} jogador(es) reconhecido(s)`
            + (skippedPlayers ? `, ${skippedPlayers} ignorado(s)` : '')
            + (resolved.missing.length ? `, ${resolved.missing.length} dado(s) sem cadastro` : '')
            + '.';
    }

    if (ignoredCount > 0) {
        showToast(`${ignoredCount} jogo(s) já cadastrado(s) ignorado(s). Carregado ${totalGames} jogo(s) novo(s).`, 'success');
    } else if (totalGames > 1) {
        showToast(`Lote carregado com ${totalGames} jogos. Revisando jogo 1 de ${totalGames}.`, 'success');
    } else if (foundPlayers || Object.keys(resolved.filled).length) {
        showToast('CSV aplicado. Revise os campos nas próximas telas.', 'success');
    } else {
        showToast('Nenhum dado do CSV foi reconhecido no cadastro. Preencha manualmente.', 'error');
    }
    nextBlock(1);
};

const renderNovoJogoPage = (jogoToEdit = null, options = {}) => {
    if (!requireAdmin('Apenas o administrador pode cadastrar ou editar jogos.')) return;

    state.isFormActive = true; // Ativa trava de segurança
    state.editingJogoId = jogoToEdit ? jogoToEdit.id : null;
    state.csvImportTeamsLocked = false;
    closeCsvMissingResolverModal();
    if (!options.preserveBatch || jogoToEdit) {
        state.csvImportBatch = null;
        state.currentCsvResolution = null;
    }
    showSection('novo-jogo');
    novoJogoContainer.innerHTML = `
        <div class="p-4" style="background: white; border-radius: var(--border-radius); box-shadow: var(--shadow);">
            <div class="block-header" style="background: none; color: var(--text-main); padding: 0 0 1rem 0; border-bottom: 2px solid #eee; margin-bottom: 1.5rem;">
                <div style="display:flex; align-items:center; gap:1rem;">
                    <button class="btn-secondary" style="padding:0.4rem 1rem; font-size:0.8rem;" id="btn-back-form">
                        <i class="fas fa-arrow-left"></i> Voltar
                    </button>
                    <h2 style="margin:0;">${jogoToEdit ? 'Editar Jogo' : 'Novo Jogo'}</h2>
                </div>
            </div>
            ${jogoToEdit ? '' : '<div id="csv-batch-slicer" class="csv-batch-slicer hidden"></div><div id="csv-missing-banner" class="csv-missing-banner hidden"></div>'}
            <form id="multi-step-form" autocomplete="off">
                ${jogoToEdit ? '' : `
                <div class="form-block active" id="block-0">
                    <div class="stats-section">
                        <div class="stats-section-title">Importar CSV de Jogos</div>
                        <div class="p-4">
                            <p style="margin:0 0 1rem 0; color:#555; line-height:1.5;">
                                Cole abaixo o CSV/TSV (ou planilha copiada) de <strong>um ou vários jogos</strong>:
                                <br>
                                • <strong>Lote (1 linha por jogo):</strong> Data, Campeonato, Estádio, Mandante, Visitante, Gols mandante, Gols visitante, Árbitro, Público, Técnico Atlético, Técnico adversário, Titular 1..11 (+ saiu / substituto), Reserva 1..11 (+ saiu / substituto).
                                <br>
                                • <strong>Jogo único (1 linha por jogador):</strong> Data, Campeonato, Adversário, Mando, Gols do mandante, Gols do visitante, Estádio, Público, Renda, Árbitro, Jogador, Função, Titular, Gols, Técnico adversário.
                                <br>
                                Só preenchemos o que já estiver cadastrado; itens não encontrados serão informados para você ajustar manualmente.
                            </p>
                            <div class="form-group">
                                <label for="game-csv-paste">CSV / Planilha dos jogos</label>
                                <textarea id="game-csv-paste" rows="14" placeholder="Cole aqui o cabeçalho e as linhas de um ou vários jogos..." style="width:100%; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:0.85rem;"></textarea>
                            </div>
                            <p id="game-csv-status" style="margin:0.75rem 0 0 0; color:#666; font-size:0.9rem;"></p>
                        </div>
                    </div>
                    <div class="flex-end">
                        <button type="button" class="btn-secondary" id="btn-skip-game-csv">Pular e preencher manualmente</button>
                        <button type="button" class="btn-primary" id="btn-apply-game-csv">Processar CSV e avançar <i class="fas fa-chevron-right"></i></button>
                    </div>
                </div>`}
                <div class="form-block ${jogoToEdit ? 'active' : ''}" id="block-1">
                    <div class="stats-section"><div class="stats-section-title">Dados Básicos do Jogo</div><div class="p-4">
                        <div class="form-grid"><div class="form-group"><label>Temporada *</label><input type="text" name="temporada" id="game-temporada" autocomplete="off" required value="${jogoToEdit?.temporada || state.fixedSeason || new Date().getFullYear()}"><label class="checkbox-inline"><input type="checkbox" id="fix-game-season" ${state.isSeasonFixed ? 'checked' : ''}> Fixar Temporada</label></div><div class="form-group"><label>Data *</label><input type="date" name="data" id="game-data" required value="${jogoToEdit?.data || (state.fixedSeason ? `${state.fixedSeason}-01-01` : `${new Date().getFullYear()}-01-01`)}"></div><div class="form-group"><label>Rodada *</label><input type="text" name="rodada" autocomplete="off" placeholder="Ex: 1ª rodada" required value="${jogoToEdit?.rodada || ''}"></div></div>
                        <div class="form-grid"><div class="form-group"><label>Campeonato *</label><input type="text" name="campeonato" id="game-campeonato" autocomplete="off" required value="${jogoToEdit?.campeonato || state.fixedCampeonato}"><label class="checkbox-inline"><input type="checkbox" id="fix-game-camp" ${state.isCampeonatoFixed ? 'checked' : ''}> Fixar Campeonato</label></div><div class="form-group"><label>Estádio *</label><div class="stadium-input-with-photo"><img id="game-estadio-photo" class="stadium-photo-preview" alt="" hidden><div class="autocomplete-container"><input type="text" name="estadio" id="game-estadio" autocomplete="off" required value="${jogoToEdit?.estadio || ''}"></div></div></div><div class="form-group"><label>Estado do Estádio</label><input type="text" name="estadioEstado" id="game-estadio-estado" readonly value="${jogoToEdit?.estadioEstado || ''}"></div></div>
                        <div class="form-grid"><div class="form-group"><label>País do Estádio</label><input type="text" name="estadioPais" id="game-estadio-pais" readonly value="${jogoToEdit?.estadioPais || ''}"></div><div class="form-group"><label>Casa *</label><div class="club-input-with-crest"><img id="game-casa-crest" class="club-crest-preview" alt="" hidden><div class="autocomplete-container"><input type="text" name="casa" id="game-casa" autocomplete="off" required value="${jogoToEdit?.casa || ''}"></div></div></div><div class="form-group"><label>Fora *</label><div class="club-input-with-crest"><img id="game-fora-crest" class="club-crest-preview" alt="" hidden><div class="autocomplete-container"><input type="text" name="fora" id="game-fora" autocomplete="off" required value="${jogoToEdit?.fora || ''}"></div></div></div></div>
                        <div class="form-grid"><div class="form-group"><label>Gols Casa *</label><input type="number" name="golsCasa" id="game-gols-casa" required value="${jogoToEdit?.golsCasa ?? 0}"></div><div class="form-group"><label>Gols Fora *</label><input type="number" name="golsFora" id="game-gols-fora" required value="${jogoToEdit?.golsFora ?? 0}"></div><div class="form-group"><label>Vencedor</label><input type="text" name="vencedor" id="game-vencedor" readonly value="${jogoToEdit?.vencedor || (jogoToEdit ? '' : 'Empate')}"></div></div>
                    </div></div><div class="flex-end">${jogoToEdit ? '' : '<button type="button" class="btn-secondary" onclick="nextBlock(0)">Voltar</button>'}<button type="button" class="btn-primary" onclick="nextBlock(2)">Avançar <i class="fas fa-chevron-right"></i></button></div>
                </div>
                <div class="form-block" id="block-2">
                    <div class="stats-section"><div class="stats-section-title">Arbitragem e Público</div><div class="p-4">
                        <div class="form-grid">
                            <div class="form-group">
                                <label>Árbitro *</label>
                                <div style="display:flex; align-items:center; gap:0.5rem; margin-top:0.3rem;">
                                    <img id="img-game-arbitro" src="${DEFAULT_REF_PHOTO}" style="width:38px; height:38px; border-radius:50%; object-fit:cover; border:1px solid #ddd;">
                                    <input type="text" name="arbitro" id="game-arbitro" autocomplete="off" required value="${jogoToEdit?.arbitro || ''}" style="margin:0;">
                                </div>
                                <label class="checkbox-inline" style="margin-top:0.5rem;"><input type="checkbox" id="game-arb-ni" ${jogoToEdit?.arbitro === 'N/I' ? 'checked' : ''}> Não identificado</label>
                            </div>
                            <div class="form-group">
                                <label>País do Árbitro</label>
                                <input type="text" name="arbitroFederacao" id="game-arbitro-federacao" value="${jogoToEdit?.arbitroFederacao || ''}">
                            </div>
                        </div>
                        <div class="form-grid">
                            <div class="form-group">
                                <label>Assistente 1</label>
                                <div style="display:flex; align-items:center; gap:0.5rem; margin-top:0.3rem;">
                                    <img id="img-game-assistente1" src="${DEFAULT_REF_PHOTO}" style="width:38px; height:38px; border-radius:50%; object-fit:cover; border:1px solid #ddd;">
                                    <input type="text" name="assistente1" id="game-assistente1" autocomplete="off" value="${jogoToEdit?.assistente1 || ''}" style="margin:0;">
                                </div>
                            </div>
                            <div class="form-group">
                                <label>Assistente 2</label>
                                <div style="display:flex; align-items:center; gap:0.5rem; margin-top:0.3rem;">
                                    <img id="img-game-assistente2" src="${DEFAULT_REF_PHOTO}" style="width:38px; height:38px; border-radius:50%; object-fit:cover; border:1px solid #ddd;">
                                    <input type="text" name="assistente2" id="game-assistente2" autocomplete="off" value="${jogoToEdit?.assistente2 || ''}" style="margin:0;">
                                </div>
                            </div>
                            <div class="form-group">
                                <label>VAR</label>
                                <div style="display:flex; align-items:center; gap:0.5rem; margin-top:0.3rem;">
                                    <img id="img-game-var" src="${DEFAULT_REF_PHOTO}" style="width:38px; height:38px; border-radius:50%; object-fit:cover; border:1px solid #ddd;">
                                    <input type="text" name="varArbitro" id="game-var" autocomplete="off" value="${jogoToEdit?.varArbitro || ''}" style="margin:0;">
                                </div>
                            </div>
                        </div>
                        <div class="form-grid"><div class="form-group"><label>Público *</label><input type="text" name="publico" id="game-publico" autocomplete="off" required value="${!jogoToEdit || jogoToEdit.publico === 'N/I' || jogoToEdit.publico === null || jogoToEdit.publico === undefined || jogoToEdit.publico === '' ? '' : formatPublico(jogoToEdit.publico)}"><label class="checkbox-inline"><input type="checkbox" id="game-pub-ni" ${jogoToEdit && (jogoToEdit.publico === 'N/I' || jogoToEdit.publico === null || jogoToEdit.publico === undefined || jogoToEdit.publico === '') ? 'checked' : ''}> Não identificado</label></div><div class="form-group"><label>Renda (R$) *</label><input type="text" name="renda" id="game-renda" autocomplete="off" required value="${!jogoToEdit || jogoToEdit.renda === 'N/I' || jogoToEdit.renda === null || jogoToEdit.renda === undefined || jogoToEdit.renda === '' ? '' : formatRenda(jogoToEdit.renda)}"><label class="checkbox-inline"><input type="checkbox" id="game-ren-ni" ${jogoToEdit && (jogoToEdit.renda === 'N/I' || jogoToEdit.renda === null || jogoToEdit.renda === undefined || jogoToEdit.renda === '') ? 'checked' : ''}> Não identificada</label></div><div class="form-group"><label>Ticket Médio</label><input type="text" name="ticketMedio" id="game-ticket-label" readonly value="N/I"><label class="checkbox-inline"><input type="checkbox" id="game-portoes-fechados" ${jogoToEdit?.portoesFechados ? 'checked' : ''}> Portões fechados</label></div></div>
                        <div class="form-grid tecnico-form-grid"><div class="form-group"><label>Técnico do Atlético *</label><input type="text" name="tecnicoGalo" id="game-tecnico-galo" autocomplete="off" required value="${jogoToEdit?.tecnicoGalo || state.fixedTecnicoAtle}"><label class="checkbox-inline"><input type="checkbox" id="fix-game-tec" ${state.isTecnicoFixed ? 'checked' : ''}> Fixar técnico</label></div><div class="form-group"><label>Técnico do Adversário *</label><input type="text" name="tecnicoAdv" id="game-tecnico-adv" autocomplete="off" required value="${jogoToEdit?.tecnicoAdv || ''}"></div></div>
                    </div></div><div class="flex-end"><button type="button" class="btn-secondary" onclick="nextBlock(1)">Voltar</button><button type="button" class="btn-primary" onclick="nextBlock(3)">Avançar <i class="fas fa-chevron-right"></i></button></div>
                </div>
                <div class="form-block" id="block-3"><div class="stats-section"><div class="stats-section-title">Pênaltis</div><div class="p-4"><div class="form-group" style="width:200px;"><label>Pênaltis</label><select name="penaltis" id="game-penaltis-toggle"><option value="Não" ${jogoToEdit?.penaltis === 'Não' ? 'selected' : ''}>Não</option><option value="Sim" ${jogoToEdit?.penaltis === 'Sim' ? 'selected' : ''}>Sim</option></select></div><div id="penaltis-placar" style="display:${jogoToEdit?.penaltis === 'Sim' ? 'grid' : 'none'};" class="form-grid"><div class="form-group"><label>Gols Pênaltis Casa</label><input type="number" name="penaltisCasa" id="game-pen-casa" value="${jogoToEdit?.penaltisCasa || 0}"></div><div class="form-group"><label>Gols Pênaltis Fora</label><input type="number" name="penaltisFora" id="game-pen-fora" value="${jogoToEdit?.penaltisFora || 0}"></div></div><div class="form-group" style="margin-top:2rem;"><label>Observações</label><textarea name="observacao" rows="6" placeholder="Observações da partida...">${jogoToEdit?.observacao || ''}</textarea></div></div></div><div class="flex-end"><button type="button" class="btn-secondary" onclick="nextBlock(2)">Voltar</button><button type="button" class="btn-primary" onclick="nextBlock(4)">Avançar <i class="fas fa-chevron-right"></i></button></div></div>
                <div class="form-block" id="block-4"><div class="stats-section"><div class="stats-section-title">Cartões - Atlético <label style="font-size:0.8rem; font-weight:normal;"><input type="checkbox" id="no-cards-galo"> Nenhum cartão</label></div><table class="stats-table"><thead><tr><th class="col-player">Jogador *</th><th class="col-med">Posição *</th><th class="col-mini">Amarelo *</th><th class="col-mini">Vermelho *</th><th class="col-mini"></th></tr></thead><tbody id="cards-galo-body"></tbody></table><button type="button" class="add-row-btn" style="margin-top:1rem;" onclick="addCardRow('galo')">+ Adicionar Cartão</button></div><div class="stats-section"><div class="stats-section-title">Cartões - Adversário <label style="font-size:0.8rem; font-weight:normal;"><input type="checkbox" id="no-cards-adv"> Nenhum cartão</label></div><table class="stats-table"><thead><tr><th class="col-player">Jogador *</th><th class="col-mini">Amarelo *</th><th class="col-mini">Vermelho *</th><th class="col-mini"></th></tr></thead><tbody id="cards-adv-body"></tbody></table><button type="button" class="add-row-btn" style="margin-top:1rem;" onclick="addCardRow('adv')">+ Adicionar Cartão</button></div><div class="flex-end"><button type="button" class="btn-secondary" onclick="nextBlock(3)">Voltar</button><button type="button" class="btn-primary" onclick="nextBlock(5)">Avançar <i class="fas fa-chevron-right"></i></button></div></div>
                <div class="form-block" id="block-5">
                    <div class="stats-section">
                        <div class="stats-section-title">Escalação do Atlético</div>
                        <div style="overflow-x: auto;">
                            <table class="stats-table">
                                <thead>
                                    <tr>
                                        <th class="col-mini">Foto</th>
                                        <th class="col-player">Jogador *</th>
                                        <th class="col-med">Posição *</th>
                                        <th class="col-mini">Idade</th>
                                        <th class="col-mini" title="Gols Marcados">Gols *</th>
                                        <th class="col-minuto">Minuto Gol</th>
                                        <th class="col-mini" title="Gols Sofridos">Gol Sofrido *</th>
                                        <th class="col-minuto">Minuto Gol Sofrido</th>
                                        <th class="col-mini">Titular</th>
                                        <th class="col-mini">Substituído</th>
                                        <th class="col-mini"></th>
                                    </tr>
                                </thead>
                                <tbody id="lineup-galo-body"></tbody>
                            </table>
                        </div>
                        <button type="button" class="add-row-btn" style="margin-top:1rem;" onclick="addLineupRow('galo')">+ Adicionar Jogador</button>
                    </div>

                    <div class="stats-section" style="margin-top:2rem;">
                        <div class="stats-section-title">Gols Contra a favor do Atlético</div>
                        <div class="p-4">
                            <div class="form-grid">
                                <div class="form-group">
                                    <label>Quantidade de Gols Contra</label>
                                    <input type="number" id="game-gc-favor" value="${jogoToEdit?.gcFavorCount || 0}" min="0" style="max-width:200px;">
                                    <div id="gc-favor-details" style="margin-top:1rem;"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="flex-end">
                        <button type="button" class="btn-secondary" onclick="nextBlock(4)">Voltar</button>
                        <button type="button" id="btn-salvar-jogo" class="btn-primary" onclick="saveNewJogo()">${jogoToEdit ? 'Atualizar' : 'Cadastrar Jogo'}</button>
                    </div>
                </div>
            </form>
        </div>
    `;
    const multiStepForm = document.getElementById('multi-step-form');
    multiStepForm?.addEventListener('keydown', event => {
        if (!event.ctrlKey || event.key !== 'Enter') return;
        if (document.querySelector('#quick-add-modal, #csv-missing-resolver-modal')) return;

        const activeBlock = multiStepForm.querySelector('.form-block.active');
        const currentBlock = Number.parseInt(activeBlock?.id.split('-')[1], 10);
        if (Number.isNaN(currentBlock)) return;

        event.preventDefault();
        if (currentBlock === 0) {
            applyGameCsvImportAndAdvance();
            return;
        }
        if (currentBlock < 5) {
            // nextBlock já confere os campos obrigatórios da etapa atual.
            nextBlock(currentBlock + 1);
            return;
        }

        // A última etapa usa as validações próprias da escalação antes de salvar.
        saveNewJogo();
    });

    document.getElementById('btn-skip-game-csv')?.addEventListener('click', () => {
        state.csvImportBatch = null;
        state.currentCsvResolution = null;
        closeCsvMissingResolverModal();
        renderCsvBatchSlicer();
        renderCsvMissingBanner([]);
        nextBlock(1);
    });
    document.getElementById('btn-apply-game-csv')?.addEventListener('click', () => applyGameCsvImportAndAdvance());
    document.getElementById('game-csv-paste')?.addEventListener('input', (e) => {
        const status = document.getElementById('game-csv-status');
        if (!status || typeof parseGamesCsv !== 'function') return;
        const val = e.target.value;
        if (!val.trim()) {
            status.textContent = '';
            return;
        }
        const preview = parseGamesCsv(val);
        if (!preview.ok) {
            status.textContent = preview.error;
            return;
        }
        if (typeof filterNewGamesFromCsvBatch === 'function') {
            const { pendingGames, ignoredGames } = filterNewGamesFromCsvBatch(preview.games, state.jogos, buildGameCsvCatalogs());
            if (!pendingGames.length) {
                status.textContent = `Todos os ${ignoredGames.length} jogo(s) deste CSV já estão cadastrados.`;
                return;
            }
            if (ignoredGames.length > 0) {
                status.textContent = `${preview.games.length} jogo(s) no CSV (${ignoredGames.length} já cadastrado(s) serão ignorados, ${pendingGames.length} novo(s)). Clique em "Processar CSV e avançar".`;
                return;
            }
        }
        status.textContent = `${preview.games.length} jogo(s) detectado(s) no CSV. Clique em "Processar CSV e avançar".`;
    });

    // Clubes, estádios e arbitragem usam busca normalizada: maiúsculas,
    // minúsculas e acentos não alteram os resultados.
    // A escalação e os cartões mantêm seu próprio autocomplete para preservar
    // a seleção pelo ID único do jogador.
    setupAutocomplete('game-tecnico-adv', 'jogos', 'tecnicoAdv', null, null, false);
    setupAutocomplete('game-arbitro', 'arbitros', 'nome');
    document.getElementById('game-arbitro').addEventListener('blur', updateRefereeInfo);
    document.getElementById('game-data').addEventListener('change', () => {
        updateRefereeInfo();
        refreshAllLineupAges();
    });

    // Sync the year in game-data when temporada changes
    document.getElementById('game-temporada').addEventListener('input', () => {
        const season = document.getElementById('game-temporada').value.trim();
        if (/^\d{4}$/.test(season)) {
            const dataInp = document.getElementById('game-data');
            const parts = dataInp.value ? dataInp.value.split('-') : [];
            const month = parts[1] || '01';
            const day = parts[2] || '01';
            dataInp.value = `${season}-${month}-${day}`;

            // Ajuste dinâmico de linhas para NOVO jogo
            if (!state.editingJogoId) {
                scheduleInputRender('novo-jogo-lineup', () => {
                    if (document.getElementById('game-temporada').value.trim() !== season) return;
                    const targetCount = parseInt(season) <= 2019 ? 14 : 16;
                    const currentRows = document.querySelectorAll('#lineup-galo-body tr').length;
                    if (currentRows !== targetCount) {
                        document.getElementById('lineup-galo-body').innerHTML = '';
                        for (let i = 0; i < targetCount; i++) addLineupRow('galo');
                    }
                });
            }
        }
    });

    setupAutocomplete('game-assistente1', 'arbitros', 'nome');
    document.getElementById('game-assistente1').addEventListener('blur', updateRefereeInfo);

    setupAutocomplete('game-assistente2', 'arbitros', 'nome');
    document.getElementById('game-assistente2').addEventListener('blur', updateRefereeInfo);

    setupAutocomplete('game-var', 'arbitros', 'nome');
    document.getElementById('game-var').addEventListener('blur', updateRefereeInfo);

    // Initial photo load if editing
    setTimeout(updateRefereeInfo, 100);
    setupAutocomplete('game-campeonato', 'competicoes', 'campeonato');
    setupAutocomplete('game-estadio', 'estadios', 'nome', null, () => updateGameStadiumPhoto());
    setupAutocomplete('game-casa', 'adversarios', 'clube', null, () => updateGameClubCrest('game-casa'));
    setupAutocomplete('game-fora', 'adversarios', 'clube', null, () => updateGameClubCrest('game-fora'));
    ['game-casa', 'game-fora'].forEach(id => {
        const input = document.getElementById(id);
        input.addEventListener('input', () => updateGameClubCrest(id));
        input.addEventListener('change', () => updateGameClubCrest(id));
        input.addEventListener('blur', () => updateGameClubCrest(id));
    });
    updateGameClubCrests();
    updateGameStadiumPhoto();
    const estInp = document.getElementById('game-estadio'); 
    estInp.addEventListener('change', () => { 
        const est = state.estadios.find(e => e.nome === estInp.value); 
        if (est) { 
            document.getElementById('game-estadio-estado').value = est.estado; 
            document.getElementById('game-estadio-pais').value = est.pais; 
            // Com CSV/Mando já aplicado, não sobrescreve Casa/Fora pelo mandante do estádio.
            if (!state.csvImportTeamsLocked) {
                if (est.mandante && est.mandante !== 'Atlético' && est.mandante !== 'Atlético-MG') { 
                    document.getElementById('game-casa').value = est.mandante; 
                    document.getElementById('game-fora').value = 'Atlético'; 
                } else if (!est.mandante) {
                    // Sem mandante definido: Atlético no Fora, Casa vazio
                    document.getElementById('game-casa').value = ''; 
                    document.getElementById('game-fora').value = 'Atlético';
                } else {
                    // Mandante é o Atlético
                    document.getElementById('game-casa').value = est.mandante; 
                    document.getElementById('game-fora').value = '';
                }
                updateGameClubCrests();
            }
        }
        updateGameStadiumPhoto();
    });
    estInp.addEventListener('input', updateGameStadiumPhoto);
    estInp.addEventListener('blur', updateGameStadiumPhoto);
    const updWinner = () => { const c = parseInt(document.getElementById('game-gols-casa').value)||0, f = parseInt(document.getElementById('game-gols-fora').value)||0; const casa = document.getElementById('game-casa').value, fora = document.getElementById('game-fora').value; const venced = document.getElementById('game-vencedor'); if (c > f) venced.value = casa || 'Casa'; else if (f > c) venced.value = fora || 'Fora'; else venced.value = 'Empate'; };
    ['game-gols-casa', 'game-gols-fora', 'game-casa', 'game-fora'].forEach(id => document.getElementById(id).addEventListener('input', () => {
        updWinner();
        syncFirstLineupGoalsConceded();
    }));
    const updTicket = () => { 
        const renCk = document.getElementById('game-ren-ni').checked; 
        const pubCk = document.getElementById('game-pub-ni').checked; 
        const label = document.getElementById('game-ticket-label'); 
        if (renCk || pubCk) { label.value = 'N/I'; return; } 
        const renVal = document.getElementById('game-renda').value;
        const pubVal = document.getElementById('game-publico').value;
        const r = (parseInt(String(renVal).replace(/\D/g, '')) || 0) / 100;
        const p = parseInt(String(pubVal).replace(/\D/g, '')) || 0;
        label.value = (p > 0) ? formatCurrency(r/p) : 'N/I'; 
    };
    ['game-renda', 'game-publico', 'game-ren-ni', 'game-pub-ni'].forEach(id => document.getElementById(id)?.addEventListener('input', updTicket));
    ['game-ren-ni', 'game-pub-ni'].forEach(id => document.getElementById(id)?.addEventListener('change', updTicket));
    
    // Header Back navigation logic
    document.getElementById('btn-back-form').onclick = () => {
        const activeBlock = document.querySelector('.form-block.active');
        const blockNum = parseInt(activeBlock?.id.split('-')[1] || 1);
        const firstBlock = document.getElementById('block-0') ? 0 : 1;
        if (blockNum > firstBlock) {
            nextBlock(blockNum - 1);
        } else {
            const pendingCount = state.csvImportBatch ? getCsvBatchStats(state.csvImportBatch).pending : 0;
            if (pendingCount > 0 && !confirm(`Ainda há ${pendingCount} jogo(s) pendente(s) no lote CSV. Deseja sair mesmo assim?`)) {
                return;
            }
            state.csvImportBatch = null;
            state.currentCsvResolution = null;
            closeCsvMissingResolverModal();
            state.isFormActive = false; // Desativa trava ao cancelar/voltar
            showSection('jogos');
        }
    };
    
    // Gols Contra logic
    const setupGCFields = (inputId, containerId, dataList = null) => {
        const inp = document.getElementById(inputId);
        const cont = document.getElementById(containerId);
        if (!inp || !cont) return;
        
        const updateGCHtml = () => {
            const count = parseInt(inp.value || 0);
            const currentInputs = cont.querySelectorAll('.gc-wrapper').length;
            
            // Se o contador diminuir, removemos os últimos
            if (count < currentInputs) {
                for (let i = currentInputs; i > count; i--) {
                    cont.lastElementChild?.remove();
                }
            } 
            // Se o contador aumentar, adicionamos novos sem apagar os Já preenchidos
            else if (count > currentInputs) {
                for (let i = currentInputs; i < count; i++) {
                    const wrapper = document.createElement('div');
                    wrapper.className = 'gc-wrapper';
                    wrapper.style.display = 'flex'; wrapper.style.alignItems = 'center'; wrapper.style.gap = '0.3rem';
                    wrapper.style.marginTop = '0.3rem';
                    wrapper.innerHTML = `
                        <input type="number" class="gc-min" placeholder="Min" style="width:60px; padding:0.2rem;" value="${dataList?.[i]?.min || ''}">
                        <select class="gc-tempo" style="padding:0.2rem;"><option value="1" ${dataList?.[i]?.tempo === '1' ? 'selected' : ''}>1T</option><option value="2" ${dataList?.[i]?.tempo === '2' ? 'selected' : ''}>2T</option></select>
                        <span style="font-size:0.7rem; color:#666;">${inputId.includes('favor') ? 'Pro' : 'Contra'}</span>
                    `;
                    
                    const mi = wrapper.querySelector('.gc-min');
                    const ts = wrapper.querySelector('.gc-tempo');
                    mi.addEventListener('input', (e) => {
                        const t = convertMatchTime(e.target.value);
                        if (t.tempo === 2) { e.target.value = t.min; ts.value = '2'; }
                    });
                    
                    cont.appendChild(wrapper);
                }
            }
        };
        
        inp.addEventListener('input', updateGCHtml);
        inp.addEventListener('change', updateGCHtml); // Backup para mudanças via botões
        if(dataList && dataList.length > 0) updateGCHtml();
    };

    setupGCFields('game-gc-favor', 'gc-favor-details', jogoToEdit?.gcFavorList);


    const setupNIToggle = (checkId, inputId) => {
        const ck = document.getElementById(checkId); const inp = document.getElementById(inputId);
        if(!ck || !inp) return;
        ck.onchange = () => {
            const isChecked = ck.checked;
            inp.disabled = isChecked;
            inp.parentElement.classList.toggle('disabled', isChecked);
            if(isChecked) {
                inp.dataset.oldValue = inp.value;
                inp.value = '';
            } else if (inp.dataset.oldValue) {
                // Restore value if it was previously set, but only if current is empty
                if(!inp.value) inp.value = inp.dataset.oldValue;
            }
            updTicket();
        };
        // Initial state
        if(ck.checked) { inp.disabled = true; inp.parentElement.classList.add('disabled'); }
    };
    setupNIToggle('game-arb-ni', 'game-arbitro'); setupNIToggle('game-pub-ni', 'game-publico'); setupNIToggle('game-ren-ni', 'game-renda');
    
    const ckPF = document.getElementById('game-portoes-fechados');
    if(ckPF) {
        ckPF.onchange = () => {
            const isChecked = ckPF.checked;
            const inP = document.getElementById('game-publico');
            const inR = document.getElementById('game-renda');
            const ckPNI = document.getElementById('game-pub-ni');
            const ckRNI = document.getElementById('game-ren-ni');
            
            if(isChecked) {
                if(ckPNI) ckPNI.checked = false;
                if(ckRNI) ckRNI.checked = false;
                inP.value = 0;
                inR.value = 0;
                inP.disabled = true;
                inR.disabled = true;
                inP.parentElement.classList.add('disabled');
                inR.parentElement.classList.add('disabled');
            } else {
                inP.disabled = false;
                inR.disabled = false;
                inP.parentElement.classList.remove('disabled');
                inR.parentElement.classList.remove('disabled');
            }
            updTicket();
        };

        // Listeners para máscaras de Público e Renda
        const inP = document.getElementById('game-publico');
        const inR = document.getElementById('game-renda');

        if (inP) {
            inP.addEventListener('input', (e) => {
                let val = e.target.value.replace(/\D/g, '');
                if (val) {
                    e.target.value = attendanceFormatter.format(Number(val));
                }
            });
        }

        if (inR) {
            inR.addEventListener('input', (e) => {
                let val = e.target.value.replace(/\D/g, '');
                if (val) {
                    const num = parseInt(val) / 100;
                    e.target.value = revenueFormatter.format(num);
                }
            });
        }

        if(ckPF.checked) {
            document.getElementById('game-publico').disabled = true;
            document.getElementById('game-renda').disabled = true;
            document.getElementById('game-publico').parentElement.classList.add('disabled');
            document.getElementById('game-renda').parentElement.classList.add('disabled');
        }
    }
    document.getElementById('game-penaltis-toggle').addEventListener('change', (e) => { document.getElementById('penaltis-placar').style.display = e.target.value === 'Sim' ? 'grid' : 'none'; });
    if(!jogoToEdit) {
        const seasonVal = parseInt(document.getElementById('game-temporada').value) || 2026;
        const initialRows = seasonVal <= 2019 ? 14 : 16;
        for(let i=0; i<initialRows; i++) addLineupRow('galo');
        syncFirstLineupGoalsConceded();
    } else {
        jogoToEdit.cartoesGalo?.forEach(c => addCardRow('galo', c));
        jogoToEdit.cartoesAdv?.forEach(c => addCardRow('adv', c));
        jogoToEdit.lineupGalo?.forEach(l => addLineupRow('galo', l));
        syncLineupSubstitutionsFromEntries();
        syncFirstLineupGoalsConceded();
        updTicket();
        updWinner();
    }
};

const addCardRow = (team, data = null) => {
    const isAdv = team === 'adv'; const tbody = document.getElementById(`cards-${team}-body`); const row = document.createElement('tr'); const season = document.getElementById('game-temporada').value;
    const selectedPlayer = isAdv ? null : getPlayerFromGameReference(data, season);
    const isSeasonUpTo2006 = Number.parseInt(season, 10) <= 2006;
    const yellowVal = data?.amarelo ?? (isSeasonUpTo2006 ? 0 : 1);
    const redVal = data?.red ?? (isSeasonUpTo2006 ? 1 : 0);
    row.innerHTML = `<td class="col-player">${isAdv ? `<input type="text" placeholder="Adversário" class="card-player-inp" value="${data?.jogador || 'Adversário'}" required>` : `<div class="autocomplete-container"><input type="text" placeholder="Jogador" class="card-player-inp" data-jogador-id="${selectedPlayer?.id || ''}" data-global-jogador-id="${data?.idJogador || selectedPlayer?.id_jogador || ''}" value="${data?.jogador || ''}" required></div>`}</td>${isAdv ? '' : `<td><input type="text" class="pos-inp" readonly value="${data?.posicao || '-' }" required></td>`}<td><select class="yellow-sel" required><option value="0" ${yellowVal == 0 ? 'selected' : '' }>0</option><option value="1" ${yellowVal == 1 ? 'selected' : '' }>1</option></select></td><td><select class="red-sel" required><option value="0" ${redVal == 0 ? 'selected' : '' }>0</option><option value="1" ${redVal == 1 ? 'selected' : '' }>1</option></select></td><td class="col-mini"><button type="button" class="btn-icon" onclick="removeLineupRow(this)" title="Remover da lista"><i class="fas fa-times" style="color:#7f8c8d;"></i></button></td>`;
    
    // TAB behavior for cards
    const inputsOnRow = row.querySelectorAll('input, select');
    inputsOnRow.forEach(inpRow => {
        inpRow.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                // Se for a coluna jogador (classe card-player-inp), pula para linha de baixo
                if (inpRow.classList.contains('card-player-inp')) {
                    e.preventDefault();
                    const targetTr = e.shiftKey ? row.previousElementSibling : row.nextElementSibling;
                    if (targetTr) {
                        const targetInp = targetTr.querySelector('.card-player-inp');
                        if (targetInp) targetInp.focus();
                    }
                }
                // Outros campos (selects) mantêm comportamento padrão do Tab (muda de coluna)
            }
        });
    });

    if(!isAdv) { 
        const inp = row.querySelector('.card-player-inp'); 
        const id = 'cq-'+Date.now()+Math.random(); 
        inp.id = id; 
        setTimeout(() => { 
            let selectedCardPlayerKeys = new Set();
            let selectedCardDisplayKeys = new Set();
            let lineupPlayerKeys = new Set();
            let lineupDisplayKeys = new Set();
            let selectionVersion = -1;
            setupAutocomplete(id, 'jogadores', 'nome_guerra', 
                p => {
                    const gS = document.getElementById('game-temporada')?.value?.trim();
                    const pS = String(p.temporada || '').trim();
                    if ((gS && pS !== gS) || p.posicao === 'Técnico') return false;
                    if (selectionVersion !== inp._autocompleteInputVersion) {
                        selectionVersion = inp._autocompleteInputVersion;
                        // Evita o mesmo jogador em duas linhas de cartão — não na escalação.
                        selectedCardPlayerKeys = new Set(
                            Array.from(document.querySelectorAll('#cards-galo-body .card-player-inp'))
                                .filter(otherInput => otherInput !== inp)
                                .map(otherInput => getSelectedLineupPlayerKey(otherInput, gS))
                                .filter(Boolean)
                        );
                        selectedCardDisplayKeys = new Set(
                            Array.from(document.querySelectorAll('#cards-galo-body .card-player-inp'))
                                .filter(otherInput => otherInput !== inp)
                                .map(otherInput => {
                                    const name = normalizeString(otherInput.value);
                                    const position = normalizeString(otherInput.closest('tr')?.querySelector('.pos-inp')?.value);
                                    return name && position && position !== '-' ? `${name}|${position}` : null;
                                })
                                .filter(Boolean)
                        );
                        lineupPlayerKeys = new Set(
                            Array.from(document.querySelectorAll('#lineup-galo-body .line-player-inp'))
                                .map(otherInput => getSelectedLineupPlayerKey(otherInput, gS))
                                .filter(Boolean)
                        );
                        lineupDisplayKeys = new Set(
                            Array.from(document.querySelectorAll('#lineup-galo-body .line-player-inp'))
                                .map(getLineupPlayerDisplayKey)
                                .filter(Boolean)
                        );
                    }
                    const playerKey = getPlayerSelectionKey(p);
                    const displayKey = getPlayerDisplayKey(p);
                    if (selectedCardPlayerKeys.has(playerKey) || selectedCardDisplayKeys.has(displayKey)) {
                        return false;
                    }
                    // Se a escalação já tem jogadores, prioriza quem está nela (ex.: Adriano).
                    if (lineupPlayerKeys.size > 0 || lineupDisplayKeys.size > 0) {
                        return lineupPlayerKeys.has(playerKey) || lineupDisplayKeys.has(displayKey);
                    }
                    return true;
                },
                (res) => {
                    inp.dataset.jogadorId = String(res.id);
                    inp.dataset.globalJogadorId = String(res.id_jogador || '');
                    const posInp = row.querySelector('.pos-inp');
                    if (posInp) posInp.value = res.posicao || '-';
                    const nextTr = row.nextElementSibling;
                    if (nextTr) {
                        const nextInp = nextTr.querySelector('.card-player-inp');
                        if (nextInp) nextInp.focus();
                    }
                }
            ); 
            
            inp.addEventListener('input', () => {
                delete inp.dataset.jogadorId;
                delete inp.dataset.globalJogadorId;
            });
            inp.addEventListener('blur', () => { 
                const currentSeason = document.getElementById('game-temporada').value;
                const player = getSelectedPlayer(inp, currentSeason);
                if(player) { 
                    inp.dataset.jogadorId = String(player.id);
                    inp.dataset.globalJogadorId = String(player.id_jogador || '');
                    const posInp = row.querySelector('.pos-inp');
                    if (posInp) posInp.value = player.posicao; 
                } 
            }); 
        }, 10); 
    }
    tbody.appendChild(row);
};

const updateLineupPlayerPhoto = (row, player) => {
    const image = row.querySelector('.mini-foto');
    const input = row.querySelector('.line-player-inp');
    if (!image || !input || !player) return;
    image.src = player.foto || DEFAULT_PLAYER_PHOTO;
    if (!window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) return;
    const playerId = String(player.id);
    void requestMedia('jogadores', player.id).then(photo => {
        if (row.isConnected && input.dataset.jogadorId === playerId) image.src = photo;
    }).catch(error => console.warn('Não foi possível carregar a foto do jogador.', error));
};

const getGameDateForAge = () => document.getElementById('game-data')?.value || new Date().toISOString().split('T')[0];

const updateLineupPlayerAge = (row, player = null) => {
    const ageInp = row?.querySelector('.age-inp');
    if (!ageInp) return;
    const season = document.getElementById('game-temporada')?.value;
    const resolved = player || getSelectedPlayer(row.querySelector('.line-player-inp'), season);
    ageInp.value = resolved?.nascimento
        ? calculateAge(resolved.nascimento, getGameDateForAge())
        : '';
};

const refreshAllLineupAges = () => {
    document.querySelectorAll('#lineup-galo-body tr').forEach(row => updateLineupPlayerAge(row));
};

// Reserva que entra no jogo (titular desmarcado) marca automaticamente
// o jogador da linha de cima como substituído.
const syncLineupSubstitutionsFromEntries = () => {
    document.querySelectorAll('#lineup-galo-body tr').forEach(row => {
        const titular = row.querySelector('.titular-ck');
        const playerName = row.querySelector('.line-player-inp')?.value?.trim();
        if (!titular || titular.checked || !playerName) return;
        const prevSub = row.previousElementSibling?.querySelector('.sub-ck');
        if (prevSub) prevSub.checked = true;
    });
};

const getAdversarioGoalsAgainstAtletico = () => {
    const casa = document.getElementById('game-casa')?.value;
    const fora = document.getElementById('game-fora')?.value;
    const golsCasa = Number.parseInt(document.getElementById('game-gols-casa')?.value, 10) || 0;
    const golsFora = Number.parseInt(document.getElementById('game-gols-fora')?.value, 10) || 0;
    if (isAtletico(casa)) return golsFora;
    if (isAtletico(fora)) return golsCasa;
    return null;
};

// O primeiro da escalação (goleiro) recebe os gols marcados pelo adversário.
const syncFirstLineupGoalsConceded = () => {
    const firstRow = document.querySelector('#lineup-galo-body tr');
    const gsInp = firstRow?.querySelector('.gs-inp');
    if (!gsInp) return;

    const advGols = getAdversarioGoalsAgainstAtletico();
    if (advGols === null) return;
    if (String(gsInp.value) === String(advGols)) return;

    gsInp.value = advGols;
    gsInp.dispatchEvent(new Event('input', { bubbles: true }));
};

// Tab nas colunas de minuto sobe/desce entre os campos de minuto,
// sem ir para o select de tempo ao lado nem para Titular.
const bindMinuteColumnTabNavigation = (element) => {
    if (!element || element.dataset.minuteTabBound) return;
    element.dataset.minuteTabBound = 'true';

    element.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;

        const cell = element.closest('td');
        const row = element.closest('tr');
        if (!cell || !row) return;

        const minuteSelector = cell.classList.contains('min-goals-td')
            ? '.min-g-inp'
            : '.min-gs-inp';
        const minutesInCell = Array.from(cell.querySelectorAll(minuteSelector));
        if (!minutesInCell.length) return;

        // Se o foco está no select de tempo, trata como o minuto do mesmo wrap.
        const currentMinute = element.matches(minuteSelector)
            ? element
            : element.closest('.minuto-gol-wrap')?.querySelector(minuteSelector);
        if (!currentMinute) return;

        event.preventDefault();
        const index = minutesInCell.indexOf(currentMinute);
        const nextIndex = event.shiftKey ? index - 1 : index + 1;

        if (nextIndex >= 0 && nextIndex < minutesInCell.length) {
            const target = minutesInCell[nextIndex];
            target.focus();
            if (target.select) target.select();
            return;
        }

        const colIndex = Array.from(row.children).indexOf(cell);
        let targetRow = event.shiftKey ? row.previousElementSibling : row.nextElementSibling;
        while (targetRow) {
            const targetCell = targetRow.children[colIndex];
            const targetMinutes = Array.from(targetCell?.querySelectorAll(minuteSelector) || []);
            if (targetMinutes.length) {
                const target = event.shiftKey
                    ? targetMinutes[targetMinutes.length - 1]
                    : targetMinutes[0];
                target.focus();
                if (target.select) target.select();
                return;
            }
            targetRow = event.shiftKey ? targetRow.previousElementSibling : targetRow.nextElementSibling;
        }
    });
};

const addLineupRow = (team, data = null) => {
    const isAdv = team === 'adv';
    const tbody = document.getElementById(`lineup-${team}-body`);
    const row = document.createElement('tr');
    const season = document.getElementById('game-temporada').value;
    const selectedPlayer = isAdv ? null : getPlayerFromGameReference(data, season);
    const selectedPlayerKey = selectedPlayer
        ? getPlayerSelectionKey(selectedPlayer)
        : data?.idJogador ? `global:${data.idJogador}` : data?.jogadorId ? `registro:${data.jogadorId}` : '';

    const initialAge = selectedPlayer?.nascimento
        ? calculateAge(selectedPlayer.nascimento, getGameDateForAge())
        : '';

    row.innerHTML = `
        <td class="col-mini"><div class="player-photo-td"><img src="${data?.foto || 'https://via.placeholder.com/35'}" class="mini-foto"></div></td>
        <td class="col-player">${isAdv ? `<input type="text" placeholder="Jogador" value="${data?.jogador || ''}" required>` : `<div class="autocomplete-container"><input type="text" placeholder="Jogador" class="line-player-inp" data-jogador-id="${selectedPlayer?.id || ''}" data-global-jogador-id="${data?.idJogador || selectedPlayer?.id_jogador || ''}" data-selected-player-key="${selectedPlayerKey}" value="${data?.jogador || ''}" required></div>`}</td>
        <td class="col-med"><input type="text" class="pos-inp" ${isAdv ? '' : 'readonly'} value="${data?.posicao || '-'}" required></td>
        <td class="col-mini"><input type="text" class="age-inp" readonly value="${initialAge}" title="Idade na data do jogo"></td>
        <td class="col-mini"><input type="number" class="goals-inp" value="${data?.golsCount || 0}" style="width:40px;" required></td>
        <td class="min-goals-td col-minuto"></td>
        <td class="col-mini"><input type="number" class="gs-inp" value="${data?.gsCount || 0}" style="width:40px;" required></td>
        <td class="min-gs-td col-minuto"></td>
        <td class="col-mini"><input type="checkbox" class="titular-ck" ${(data ? data.titular : true) ? 'checked' : ''}></td>
        <td class="col-mini"><input type="checkbox" class="sub-ck" ${(data ? data.substituido : false) ? 'checked' : ''}></td>
        <td class="col-mini"><button type="button" class="btn-icon" onclick="removeLineupRow(this)" title="Remover da lista"><i class="fas fa-user-minus" style="color:#7f8c8d;"></i></button></td>
    `;

    const markPreviousAsSubstituted = () => {
        const playerName = row.querySelector('.line-player-inp')?.value?.trim();
        if (!playerName) return;
        const prevSub = row.previousElementSibling?.querySelector('.sub-ck');
        if (prevSub) prevSub.checked = true;
    };

    row.querySelector('.sub-ck').addEventListener('change', event => {
        if (!event.target.checked) return;

        const nextTitular = row.nextElementSibling?.querySelector('.titular-ck');
        if (nextTitular) nextTitular.checked = false;
    });

    row.querySelector('.titular-ck').addEventListener('change', event => {
        // Quem entra durante o jogo (titular desmarcado) marca o da linha de cima como substituído.
        if (!event.target.checked) markPreviousAsSubstituted();
    });

    const gInp = row.querySelector('.goals-inp'), minCont = row.querySelector('.min-goals-td');
    const updateGoals = () => {
        minCont.innerHTML = '';
        for (let i = 0; i < parseInt(gInp.value || 0); i++) {
            const wrap = document.createElement('div');
            wrap.className = 'minuto-gol-wrap';
            const mi = document.createElement('input'); mi.type = 'number'; mi.placeholder = 'Min'; mi.className = 'min-g-inp'; mi.value = data?.golsMin?.[i] || '';
            const ts = document.createElement('select'); ts.className = 'tempo-g-sel'; ts.innerHTML = '<option value="1">1T</option><option value="2">2T</option>'; ts.value = data?.golsTempo?.[i] || '1';
            mi.addEventListener('input', (e) => { const t = convertMatchTime(e.target.value); if (t.tempo === 2) { e.target.value = t.min; ts.value = '2'; } });
            bindMinuteColumnTabNavigation(mi);
            bindMinuteColumnTabNavigation(ts);
            wrap.appendChild(mi); wrap.appendChild(ts); minCont.appendChild(wrap);
        }
    };
    gInp.addEventListener('input', updateGoals); if (data?.golsCount > 0) updateGoals();

    const gsInp = row.querySelector('.gs-inp'), minGsCont = row.querySelector('.min-gs-td');
    const updateGS = () => {
        minGsCont.innerHTML = '';
        for (let i = 0; i < parseInt(gsInp.value || 0); i++) {
            const wrap = document.createElement('div');
            wrap.className = 'minuto-gol-wrap';
            const mi = document.createElement('input'); mi.type = 'number'; mi.placeholder = 'Min'; mi.className = 'min-gs-inp'; mi.value = data?.gsMin?.[i] || '';
            const ts = document.createElement('select'); ts.className = 'tempo-gs-sel'; ts.innerHTML = '<option value="1">1T</option><option value="2">2T</option>'; ts.value = data?.gsTempo?.[i] || '1';
            mi.addEventListener('input', (e) => { const t = convertMatchTime(e.target.value); if (t.tempo === 2) { e.target.value = t.min; ts.value = '2'; } });
            bindMinuteColumnTabNavigation(mi);
            bindMinuteColumnTabNavigation(ts);
            wrap.appendChild(mi); wrap.appendChild(ts); minGsCont.appendChild(wrap);
        }
    };
    gsInp.addEventListener('input', updateGS); if (data?.gsCount > 0) updateGS();

    if(!isAdv) { 
        const inp = row.querySelector('.line-player-inp'); 
        const id = 'lq-'+Date.now()+Math.random(); 
        inp.id = id; 
        setTimeout(() => { 
            setupAutocomplete(id, 'jogadores', 'nome_guerra', 
                p => {
                    const gS = document.getElementById('game-temporada')?.value?.trim();
                    const pS = String(p.temporada || '').trim();
                    return (!gS || pS === gS) && p.posicao !== 'Técnico';
                },
                (res) => {
                    inp.dataset.jogadorId = String(res.id);
                    inp.dataset.globalJogadorId = String(res.id_jogador || '');
                    setSelectedLineupPlayerKey(inp, res);
                    updateLineupPlayerPhoto(row, res);
                    updateLineupPlayerAge(row, res);
                    row.querySelector('.pos-inp').value = res.posicao || '-';
                    const nextTr = row.nextElementSibling;
                    if (nextTr) {
                        const nextInp = nextTr.querySelector('.line-player-inp');
                        if (nextInp) nextInp.focus();
                    }
                }
            ); 
            
            // Vertical Tab Navigation Logic for all inputs in the row
            const inputs = row.querySelectorAll('input, select');
            inputs.forEach(inp => {
                inp.addEventListener('keydown', (e) => {
                    if (e.key === 'Tab') {
                        // Se for campo de Gols (GM) ou GS, deixa o Tab padrão (ir para próxima coluna)
                        if (inp.classList.contains('goals-inp') || inp.classList.contains('gs-inp')) return;

                        e.preventDefault();
                        const targetTr = e.shiftKey ? row.previousElementSibling : row.nextElementSibling;
                        if (targetTr) {
                            const colIndex = Array.from(row.children).indexOf(inp.closest('td'));
                            const targetTd = targetTr.children[colIndex];
                            if (targetTd) {
                                const targetInp = targetTd.querySelector('input, select');
                                if (targetInp) {
                                    targetInp.focus();
                                    if (targetInp.select) targetInp.select();
                                }
                            }
                        }
                    }
                });
            });

            inp.addEventListener('input', () => {
                delete inp.dataset.jogadorId;
                delete inp.dataset.globalJogadorId;
                delete inp.dataset.selectedPlayerKey;
                const ageInp = row.querySelector('.age-inp');
                if (ageInp) ageInp.value = '';
            });
            inp.addEventListener('blur', () => { 
                const currentSeason = document.getElementById('game-temporada').value;
                const p = getSelectedPlayer(inp, currentSeason);
                if(p) { 
                    inp.dataset.jogadorId = String(p.id);
                    inp.dataset.globalJogadorId = String(p.id_jogador || '');
                    setSelectedLineupPlayerKey(inp, p);
                    updateLineupPlayerPhoto(row, p);
                    updateLineupPlayerAge(row, p);
                    row.querySelector('.pos-inp').value = p.posicao; 
                } 
            }); 
        }, 10); 
    }
    tbody.appendChild(row);
    if (selectedPlayer) {
        updateLineupPlayerPhoto(row, selectedPlayer);
        updateLineupPlayerAge(row, selectedPlayer);
    }
};

const removeLineupRow = (btn) => {
    if (confirm('Deseja remover este jogador da lista? (Esta ação NÃO exclui o cadastro global do jogador)')) {
        btn.closest('tr').remove();
    }
};

const formatJogoDateBr = (isoDate) => {
    const raw = String(isoDate || '').trim();
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    return raw || '-';
};

const findJogosOnSameDate = (dataIso, excludeId = null) => {
    const target = String(dataIso || '').trim();
    if (!target) return [];
    return state.jogos.filter(j =>
        String(j.data || '').trim() === target
        && (excludeId == null || String(j.id) !== String(excludeId))
    );
};

const confirmDuplicateGameDate = (dataIso, excludeId = null) => {
    const duplicates = findJogosOnSameDate(dataIso, excludeId);
    if (!duplicates.length) return true;

    const details = duplicates.map(j => {
        const data = formatJogoDateBr(j.data);
        const campeonato = j.campeonato || '-';
        const mandante = j.casa || '-';
        const visitante = j.fora || '-';
        const placar = `${j.golsCasa ?? 0} x ${j.golsFora ?? 0}`;
        return `• Data: ${data}\n  Campeonato: ${campeonato}\n  Mandante: ${mandante}\n  Visitante: ${visitante}\n  Placar: ${placar}`;
    }).join('\n\n');

    return confirm(
        `Já existe ${duplicates.length === 1 ? 'um jogo cadastrado' : 'jogos cadastrados'} nesta data.\n\n`
        + `${details}\n\n`
        + 'Deseja continuar mesmo assim?'
    );
};

const saveNewJogo = () => {
    if (!requireAdmin('Apenas o administrador pode salvar jogos.')) return;

    const btnSalvar = document.getElementById('btn-salvar-jogo');
    if (btnSalvar) {
        if (btnSalvar.disabled) return;
        btnSalvar.disabled = true;
        const originalText = btnSalvar.innerText;
        btnSalvar.innerText = 'Salvando...';
        btnSalvar.dataset.originalText = originalText;
    }
    const resetBtn = () => {
        if (btnSalvar) {
            btnSalvar.disabled = false;
            btnSalvar.innerText = btnSalvar.dataset.originalText || 'Cadastrar Jogo';
        }
    };

    const fd = new FormData(document.getElementById('multi-step-form'));
    const jogo = { id: state.editingJogoId || Date.now() }; fd.forEach((v, k) => jogo[k] = v);

    if (!confirmDuplicateGameDate(jogo.data, state.editingJogoId)) {
        resetBtn();
        return;
    }

    if (shouldSkipPenaltyBlock()) {
        jogo.penaltis = 'Não';
        jogo.penaltisCasa = 0;
        jogo.penaltisFora = 0;
    }
    if(document.getElementById('game-arb-ni').checked) jogo.arbitro = 'N/I';
    
    // Processar Público e Renda (remover máscaras de forma robusta)
    if(document.getElementById('game-pub-ni').checked) {
        jogo.publico = 'N/I';
    } else {
        const pubVal = document.getElementById('game-publico').value;
        jogo.publico = parseInt(String(pubVal).replace(/\D/g, '')) || 0;
    }
    if(document.getElementById('game-ren-ni').checked) {
        jogo.renda = 'N/I';
    } else {
        const renVal = document.getElementById('game-renda').value;
        jogo.renda = (parseInt(String(renVal).replace(/\D/g, '')) || 0) / 100;
    }

    jogo.portoesFechados = document.getElementById('game-portoes-fechados')?.checked || false;
    state.isSeasonFixed = document.getElementById('fix-game-season').checked; state.fixedSeason = jogo.temporada;
    state.isCampeonatoFixed = document.getElementById('fix-game-camp').checked; state.fixedCampeonato = jogo.campeonato;
    state.isTecnicoFixed = document.getElementById('fix-game-tec').checked; state.fixedTecnicoAtle = jogo.tecnicoGalo;
    saveData('fixedSeason', state.fixedSeason); saveData('isSeasonFixed', state.isSeasonFixed);
    saveData('fixedCampeonato', state.fixedCampeonato); saveData('isCampeonatoFixed', state.isCampeonatoFixed);
    saveData('fixedTecnicoAtle', state.fixedTecnicoAtle); saveData('isTecnicoFixed', state.isTecnicoFixed);
    const adversario = getAdversarioDoJogo(jogo.casa, jogo.fora);
    if (!adversario) {
        showToast('Selecione um adversário já cadastrado para que o jogo possa registrar o ID do clube.', 'error');
        resetBtn();
        return;
    }
    jogo.adversarioId = adversario.id;

    const cardRowsGalo = Array.from(document.querySelectorAll('#cards-galo-body tr'));
    jogo.cartoesGalo = cardRowsGalo.map(row => {
        const input = row.querySelector('.card-player-inp');
        const idJogador = getSelectedPlayerGlobalId(input, jogo.temporada);
        return {
            idJogador,
            jogador: input?.value || '',
            posicao: row.querySelector('.pos-inp')?.value || '',
            amarelo: row.querySelector('.yellow-sel')?.value || '0',
            red: row.querySelector('.red-sel')?.value || '0',
            minAmarelo: '', tempoAmarelo: '1', minVermelho: '', tempoVermelho: '1'
        };
    });
    if (jogo.cartoesGalo.some(c => !c.idJogador)) {
        showToast('Selecione cada jogador do Atlético nos cartões pela lista para registrar o ID correto.', 'error');
        resetBtn();
        return;
    }
    jogo.cartoesAdv = Array.from(document.querySelectorAll('#cards-adv-body tr')).map(row => ({ 
        adversarioId: adversario.id,
        jogador: row.querySelector('.card-player-inp')?.value || 'Adversário', 
        amarelo: row.querySelector('.yellow-sel')?.value || '0', 
        red: row.querySelector('.red-sel')?.value || '0', 
        minAmarelo: '', tempoAmarelo: '1', minVermelho: '', tempoVermelho: '1' 
    }));
    
    jogo.gcFavorCount = parseInt(document.getElementById('game-gc-favor')?.value || 0);
    jogo.gcFavorList = Array.from(document.getElementById('gc-favor-details')?.children || []).map(div => ({
        min: div.querySelector('.gc-min')?.value || '',
        tempo: div.querySelector('.gc-tempo')?.value || '1'
    }));

    jogo.lineupGalo = [];
    Array.from(document.querySelectorAll('#lineup-galo-body tr')).forEach(r => {
        const playerInput = r.querySelector('.line-player-inp');
        const l = playerInput?.value || r.querySelector('input[placeholder="Jogador"]')?.value;
        if (!l || l.trim() === '' || l === 'Jogador') return; // Filtra linhas vazias
        const idJogador = getSelectedPlayerGlobalId(playerInput, jogo.temporada);
        const gsInps = r.querySelectorAll('.gs-inp');
        const gsCnt = gsInps.length > 0 ? parseInt(gsInps[0].value || 0) : 0;
        
        jogo.lineupGalo.push({
            foto: r.querySelector('img')?.src || 'https://via.placeholder.com/35',
            idJogador,
            jogador: l,
            posicao: r.querySelector('.pos-inp')?.value || '-',
            golsCount: parseInt(r.querySelector('.goals-inp')?.value || 0),
            golsMin: Array.from(r.querySelectorAll('.min-g-inp')).map(i => i.value),
            golsTempo: Array.from(r.querySelectorAll('.tempo-g-sel')).map(i => i.value),
            gsCount: gsCnt,
            gsMin: Array.from(r.querySelectorAll('.min-gs-inp')).map(i => i.value),
            gsTempo: Array.from(r.querySelectorAll('.tempo-gs-sel')).map(i => i.value),
            titular: r.querySelector('.titular-ck')?.checked || false,
            substituido: r.querySelector('.sub-ck')?.checked || false
        });
    });

    if (jogo.lineupGalo.some(l => !l.idJogador)) {
        showToast('Selecione cada jogador da escalação pela lista para registrar o ID correto.', 'error');
        resetBtn();
        return;
    }

    const titularesCount = jogo.lineupGalo.filter(l => l.titular).length;
    if (titularesCount !== 11) {
        alert(`Erro de Validação: O número de jogadores titulares deve ser exatamente 11. Você marcou ${titularesCount}.`);
        resetBtn();
        return;
    }

    // Checar duplicatas na escalação
    const lineupIds = jogo.lineupGalo.map(l => String(l.idJogador));
    const duplicates = lineupIds.filter((id, idx) => lineupIds.indexOf(id) !== idx);
    if (duplicates.length > 0) {
        const dupNames = [...new Set(duplicates)].map(id => getPlayerByGlobalId(id)?.nome_guerra || id).join(', ');
        showToast(`Erro de Validação: O(s) jogador(es) "${dupNames}" está(ão) inserido(s) mais de uma vez na escalação.`, 'error');
        resetBtn();
        return;
    }


    const golsGalo = parseInt(jogo.casa === 'Atlético' ? jogo.golsCasa : jogo.golsFora) || 0;
    const golsLineup = jogo.lineupGalo.reduce((acc, obj) => acc + obj.golsCount, 0);
    const gsTotal = jogo.lineupGalo.reduce((acc, obj) => acc + obj.gsCount, 0);
    const advGols = parseInt(jogo.casa === 'Atlético' ? jogo.golsFora : jogo.golsCasa) || 0;

    if (gsTotal !== advGols) {
        alert(`Erro de Validação: A quantidade de Gols Sofridos informada na escalação (${gsTotal}) não confere com os gols marcados pelo adversário (${advGols}). Ajuste os valores para salvar o jogo.`);
        resetBtn();
        return;
    }

    const totalGolsCalculado = golsLineup + jogo.gcFavorCount;
    if (totalGolsCalculado !== golsGalo) {
        showToast(`Erro de Validação: A soma de gols dos jogadores (${golsLineup}) + gols contra a favor (${jogo.gcFavorCount}) totaliza ${totalGolsCalculado}, mas o placar do Atlético informado é ${golsGalo}. Ajuste a escalação ou o placar para salvar.`, 'error');
        resetBtn();
        return;
    }

    const doSaveJogo = async () => {
        // Remove fotos para economizar espaço e evitar erros de schema imediato
        const jogoParaSalvar = {
            ...jogo,
            lineupGalo: (jogo.lineupGalo || []).map(({ foto, jogadorId, ...player }) => player),
            cartoesGalo: (jogo.cartoesGalo || []).map(({ jogadorId, ...player }) => player)
        };

        // Atualiza a interface antes de esperar a resposta da rede. Em jogos com
        // escalações grandes o upload do JSON pode levar alguns segundos; o
        // usuário não deve permanecer preso na última etapa durante esse tempo.
        const activeBatch = !state.editingJogoId ? state.csvImportBatch : null;
        const activeBatchItem = activeBatch ? activeBatch.items[activeBatch.currentIndex] : null;
        const existingIndex = state.jogos.findIndex(j => String(j.id) === String(jogo.id));
        const previousJogo = existingIndex >= 0 ? state.jogos[existingIndex] : null;
        const actionLabel = existingIndex >= 0 ? 'Jogo atualizado' : 'Jogo cadastrado';
        if (existingIndex >= 0) {
            state.jogos[existingIndex] = jogo;
        } else {
            state.jogos.push(jogo);
        }

        if (activeBatch && activeBatchItem) {
            activeBatchItem.status = 'saved';
            activeBatchItem.savedGameId = jogo.id;
            const stats = getCsvBatchStats(activeBatch);
            const nextIndex = findNextPendingBatchIndex(activeBatch, activeBatch.currentIndex);
            if (nextIndex !== -1) {
                loadBatchGameAtIndex(nextIndex);
                showToast(`Jogo salvo (${stats.saved}/${stats.total} inseridos). Próximo jogo carregado!`, 'success');
            } else {
                state.csvImportBatch = null;
                state.currentCsvResolution = null;
                closeCsvMissingResolverModal();
                state.isFormActive = false;
                showSection('jogos');
                showToast(`Lote concluído! ${stats.saved} de ${stats.total} jogo(s) cadastrado(s). Sincronizando...`, 'success');
            }
        } else {
            state.currentCsvResolution = null;
            closeCsvMissingResolverModal();
            state.isFormActive = false;
            showSection('jogos');
            showToast(`${actionLabel}. Sincronizando com o banco...`, 'success');
        }
        
        try {
            await saveData('jogos', [jogoParaSalvar]);
            if (!activeBatch) {
                showToast(`${actionLabel} e sincronizado com sucesso!`, 'success');
            }
        } catch (error) {
            console.error('Erro detalhado ao salvar:', error);
            // A interface foi atualizada de forma otimista. Se o banco rejeitar
            // o envio, restaura exatamente o estado que havia antes do salvamento.
            if (previousJogo) {
                const currentIndex = state.jogos.findIndex(j => String(j.id) === String(jogo.id));
                if (currentIndex >= 0) state.jogos[currentIndex] = previousJogo;
            } else {
                state.jogos = state.jogos.filter(j => String(j.id) !== String(jogo.id));
            }
            if (activeBatchItem) {
                activeBatchItem.status = 'pending';
                activeBatchItem.savedGameId = null;
                if (state.csvImportBatch === activeBatch) {
                    renderCsvBatchSlicer();
                }
            }
            markTableDataChanged('jogos');
            void saveTableSnapshotToCache('jogos');
            renderJogos();
            // A mensagem Já foi exibida pelo saveData, mas podemos tratar casos específicos:
            if (error.message?.includes('schema')) {
                showToast('Erro de Schema no Supabase. O banco de dados está desatualizado.', 'error');
            } else {
                showToast('O jogo não foi salvo no banco. A alteração local foi desfeita.', 'error');
            }
        } finally {
            resetBtn();
        }
    };

    doSaveJogo();
};



// COMPARATIVO FUNCTIONS
const renderComparativo = () => {
    const seasons = [...new Set(state.jogos.map(j => j.temporada))].sort((a,b) => b - a);
    const coaches = [...new Set(state.jogos.map(j => j.tecnicoGalo))].sort();
    
    // Prepare unique list of players with formatted name for autocomplete (avoids duplicates across seasons)
    const uniquePlayersMap = {};
    state.jogadores.forEach(j => {
        const sn = `${j.nome_guerra} - ${j.nome_completo}`;
        if (!uniquePlayersMap[sn]) {
            uniquePlayersMap[sn] = { ...j, searchName: sn };
        }
    });
    state.jogadoresComparativo = Object.values(uniquePlayersMap).sort((a,b) => a.nome_guerra.localeCompare(b.nome_guerra));

    // Helper to avoid duplicate coaches in autocomplete
    state.tecnicosList = [...new Set(state.jogos.map(j => j.tecnicoGalo))].map(t => ({ nome: t }));

    [1,2,3,4,5].forEach(i => {
        populateFilter(`comp-t${i}`, seasons);
        setupAutocomplete(`comp-tec${i}`, 'tecnicosList', 'nome', null); 
        setupAutocomplete(`comp-jog${i}`, 'jogadoresComparativo', 'searchName', null);
    });
    
    // Add change listeners for autocomplete inputs (manual because setupAutocomplete doesn't trigger 'change' always)
    document.querySelectorAll('.comp-inp').forEach(inp => {
        if (inp.dataset.comparativoBound) return;
        inp.addEventListener('blur', () => scheduleInputRender('comparativo', updateComparativo));
        inp.dataset.comparativoBound = 'true';
    });

    const updateComparativo = () => {
        const scenarios = [1,2,3,4,5].map(i => {
            const jogVal = document.getElementById(`comp-jog${i}`).value;
            // Extract war name from "War Name - Full Name"
            const warName = jogVal && jogVal.includes(' - ') ? jogVal.split(' - ')[0] : jogVal;

            return {
                temporada: document.getElementById(`comp-t${i}`).value,
                tecnico: document.getElementById(`comp-tec${i}`).value,
                jogador: warName
            };
        });
        
        const container = document.getElementById('comparativo-content-container');
        
        const metricsTemplate = [
            { key: 'jogos', label: 'Jogos' },
            { key: 'vitorias', label: 'Vitórias' },
            { key: 'empates', label: 'Empates' },
            { key: 'derrotas', label: 'Derrotas' },
            { key: 'aprov', label: 'Aproveitamento' },
            { key: 'gm', label: 'Gols Marcados' },
            { key: 'gs', label: 'Gols Sofridos' },
            { key: 'saldo', label: 'Saldo de Gols' },
            { key: 'artilheiro', label: 'Melhor do Perfil' }
        ];

        const datasetsGM = [];
        const datasetsGS = [];
        const colors = ['#d4af37', '#27ae60', '#444444', '#8e44ad', '#e67e22'];

        const stats = scenarios.map((scen, idx) => {
            if (!scen.temporada && !scen.tecnico && !scen.jogador) return null;
            
            const jogos = state.jogos.filter(j => {
                if (scen.temporada && j.temporada !== scen.temporada) return false;
                if (scen.tecnico && j.tecnicoGalo !== scen.tecnico) return false;
                if (scen.jogador) {
                    const inLineup = j.lineupGalo?.some(l => l.jogador === scen.jogador);
                    if (!inLineup) return false;
                }
                return true;
            });

            let jCount=0, v=0, e=0, d=0, gm=0, gs=0;
            const golsPorJogador = {};
            const binsGM = [0,0,0,0,0,0];
            const binsGS = [0,0,0,0,0,0];
            
            jogos.forEach(j => {
                jCount++;
                const isCasa = j.casa === 'Atlético';
                const golGalo = parseInt(isCasa ? j.golsCasa : j.golsFora);
                const golAdv = parseInt(isCasa ? j.golsFora : j.golsCasa);
                
                if (scen.jogador) {
                    const l = j.lineupGalo?.find(ply => ply.jogador === scen.jogador);
                    const pGoals = parseInt(l?.golsCount || 0);
                    gm += pGoals;
                    gs += parseInt(l?.gsCount || 0);
                    
                    if (l?.golsMin) {
                        l.golsMin.forEach((m, idx) => {
                            let min = parseInt(m); if (isNaN(min)) return;
                            const tempo = parseInt(l.golsTempo?.[idx] || 1);
                            if (tempo === 2) min += 45;
                            const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                            if (bIdx >= 0) binsGM[bIdx]++;
                        });
                    }
                    if (l?.gsMin) {
                        l.gsMin.forEach((m, idx) => {
                            let min = parseInt(m); if (isNaN(min)) return;
                            const tempo = parseInt(l.gsTempo?.[idx] || 1);
                            if (tempo === 2) min += 45;
                            const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                            if (bIdx >= 0) binsGS[bIdx]++;
                        });
                    }
                } else {
                    gm += golGalo;
                    gs += golAdv;
                    
                    j.lineupGalo?.forEach(l => {
                        (l.golsMin || []).forEach((m, idx) => {
                            let min = parseInt(m); if (isNaN(min)) return;
                            const tempo = parseInt(l.golsTempo?.[idx] || 1);
                            if (tempo === 2) min += 45;
                            const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                            if (bIdx >= 0) binsGM[bIdx]++;
                        });
                        (l.gsMin || []).forEach((m, idx) => {
                            let min = parseInt(m); if (isNaN(min)) return;
                            const tempo = parseInt(l.gsTempo?.[idx] || 1);
                            if (tempo === 2) min += 45;
                            const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                            if (bIdx >= 0) binsGS[bIdx]++;
                        });
                    });

                    // Add Gols Contra in general view
                    (j.gcFavorList || []).forEach(gc => {
                        let min = parseInt(gc.min); if (isNaN(min)) return;
                        if (parseInt(gc.tempo) === 2) min += 45;
                        const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                        if (bIdx >= 0) binsGM[bIdx]++;
                    });
                    (j.gcContraList || []).forEach(gc => {
                        let min = parseInt(gc.min); if (isNaN(min)) return;
                        if (parseInt(gc.tempo) === 2) min += 45;
                        const bIdx = Math.min(Math.floor((min - 1) / 15), 5);
                        if (bIdx >= 0) binsGS[bIdx]++;
                    });
                }

                if (golGalo > golAdv) v++; else if (golGalo === golAdv) e++; else d++;

                (j.lineupGalo || []).forEach(l => {
                    const g = parseInt(l.golsCount || 0);
                    if (g > 0) golsPorJogador[l.jogador] = (golsPorJogador[l.jogador] || 0) + g;
                });
            });

            let topGol = 0, topName = '-';
            Object.keys(golsPorJogador).forEach(k => { if (golsPorJogador[k] > topGol) { topGol = golsPorJogador[k]; topName = k; } });
            
            const label = scen.temporada || scen.tecnico || scen.jogador || `Seleção ${idx+1}`;
            datasetsGM.push({ label: label, data: binsGM, backgroundColor: colors[idx], borderColor: colors[idx], borderWidth: 1 });
            datasetsGS.push({ label: label, data: binsGS, backgroundColor: colors[idx].replace(')', ', 0.7)').replace('rgb', 'rgba'), borderColor: colors[idx], borderWidth: 1 });

            // Format metrics for table
            const aprov = jCount > 0 ? ((v * 3 + e) / (jCount * 3) * 100).toFixed(1) + '%' : '0%';
            const vText = `<span style="color:#27ae60">${v}</span>`;
            const eText = `<span style="color:#f39c12">${e}</span>`;
            const dText = `<span style="color:#e74c3c">${d}</span>`;
            const saldo = gm - gs;
            const saldoText = saldo > 0 ? `<span style="color:#27ae60;font-weight:bold;">+${saldo}</span>` : `<span style="color:${saldo < 0 ? '#e74c3c' : 'black'};font-weight:bold;">${saldo}</span>`;

            return {
                label: label, jogos: jCount, vitorias: vText, empates: eText, derrotas: dText,
                aprov: `<strong>${aprov}</strong>`, gm: gm, gs: gs, saldo: saldoText, artilheiro: topGol > 0 ? `${topName} (${topGol})` : '-'
            };
        });

        const headerHtml = stats.map(st => `<th>${st ? st.label : '-'}</th>`).join('');
        const tbodyHtml = metricsTemplate.map(m => {
            const rowTds = stats.map(st => `<td>${st ? st[m.key] : '-'}</td>`).join('');
            return `<tr><td style="font-weight:bold; text-align:left; border-right: 1px solid #eee;">${m.label}</td>${rowTds}</tr>`;
        }).join('');

        container.innerHTML = `<table class="data-table" style="text-align:center;"><thead><tr><th style="padding-left:1.5rem; text-align:left; border-right: 1px solid #eee;">Métrica</th>${headerHtml}</tr></thead><tbody>${tbodyHtml}</tbody></table>`;
        renderComparativoCharts(datasetsGM, datasetsGS);
    };

    [1,2,3,4,5].forEach(i => {
        const seasonFilter = document.getElementById(`comp-t${i}`);
        if (!seasonFilter.dataset.comparativoBound) {
            seasonFilter.addEventListener('change', () => scheduleInputRender('comparativo', updateComparativo));
            seasonFilter.dataset.comparativoBound = 'true';
        }
    });

    updateComparativo();
};

window.clearComparativoFilters = () => {
    [1,2,3,4,5].forEach(i => {
        const t = document.getElementById(`comp-t${i}`);
        const tec = document.getElementById(`comp-tec${i}`);
        const jog = document.getElementById(`comp-jog${i}`);
        if(t) t.value = "";
        if(tec) tec.value = "";
        if(jog) jog.value = "";
    });
    // Trigger update
    const container = document.getElementById('comparativo-content-container');
    if (container) {
        // Find existing updateComparativo in context or just re-render the page
        renderComparativo();
    }
};

let compChartGM = null;
let compChartGS = null;

const renderComparativoCharts = (dsGM, dsGS) => {
    const bins = ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90"];
    const valueLabels = {
        id: 'comparativo-values',
        afterDatasetsDraw(chart) {
            const { ctx } = chart;
            ctx.save();
            ctx.fillStyle = '#333333';
            ctx.font = 'bold 12px Arial, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            chart.data.datasets.forEach((dataset, datasetIndex) => {
                if (!chart.isDatasetVisible(datasetIndex)) return;
                chart.getDatasetMeta(datasetIndex).data.forEach((bar, index) => {
                    const value = dataset.data[index];
                    if (value === null || value === undefined) return;
                    ctx.fillText(String(value), bar.x, Math.max(chart.chartArea.top + 14, bar.y - 5));
                });
            });
            ctx.restore();
        }
    };
    
    if (compChartGM) compChartGM.destroy();
    if (compChartGS) compChartGS.destroy();

    const ctxGM = document.getElementById('chart-comp-goals-marked').getContext('2d');
    compChartGM = new Chart(ctxGM, {
        type: 'bar',
        data: { labels: bins, datasets: dsGM },
        plugins: [valueLabels],
        options: { responsive: true, scales: { y: { beginAtZero: true, grace: '10%', ticks: { stepSize: 1 } } } }
    });

    const ctxGS = document.getElementById('chart-comp-goals-conceded').getContext('2d');
    compChartGS = new Chart(ctxGS, {
        type: 'bar',
        data: { labels: bins, datasets: dsGS },
        plugins: [valueLabels],
        options: { responsive: true, scales: { y: { beginAtZero: true, grace: '10%', ticks: { stepSize: 1 } } } }
    });
};
// ESTATESTICAS FUNCTIONS
const switchStatsTab = (tab) => {
    document.getElementById('btn-stats-coletivas').classList.toggle('active', tab === 'coletivas');
    document.getElementById('btn-stats-individuais').classList.toggle('active', tab === 'individuais');
    document.getElementById('btn-stats-tecnicos').classList.toggle('active', tab === 'tecnicos');
    document.getElementById('btn-stats-por-fase').classList.toggle('active', tab === 'por-fase');
    
    document.getElementById('stats-filters-coletivas').classList.toggle('hidden', tab !== 'coletivas');
    document.getElementById('stats-filters-individuais').classList.toggle('hidden', tab !== 'individuais');
    document.getElementById('stats-filters-tecnicos').classList.toggle('hidden', tab !== 'tecnicos');
    document.getElementById('stats-filters-por-fase').classList.toggle('hidden', tab !== 'por-fase');
    
    state.currentStatsTab = tab;
    
    // Update URL hash without breaking the navigation
    const newHash = '#estatisticas/' + tab;
    if (window.location.hash !== newHash) history.replaceState(null, '', newHash);
    
    renderEstatisticas();
};

const renderEstatisticas = () => {
    const tab = state.currentStatsTab || 'coletivas';
    const container = document.getElementById('stats-content-container');
    
    if (tab === 'coletivas') {
        renderStatsColetivas(container);
    } else if (tab === 'individuais') {
        renderStatsIndividuais(container);
    } else if (tab === 'tecnicos') {
        renderAtleticoTecnicos(container);
    } else if (tab === 'por-fase') {
        renderStatsPorFase(container);
    }
};

const getAtleticoTecnicoStats = () => {
    if (statsCache.atleticoTecnicos) return statsCache.atleticoTecnicos;

    const stats = {};
    state.jogos.forEach(j => {
        const tecnico = j.tecnicoGalo || 'N/I';
        if (!stats[tecnico]) {
            stats[tecnico] = { 
                nome: tecnico, 
                jogos: 0, v: 0, e: 0, d: 0, 
                gm: 0, gc: 0, points: 0,
                cs: 0, cg: 0,
                campeonatos: {} 
            };
        }
        
        const s = stats[tecnico];
        const camp = j.campeonato || 'Outros';
        if (!s.campeonatos[camp]) {
            s.campeonatos[camp] = { nome: camp, jogos: 0, v: 0, e: 0, d: 0, gm: 0, gc: 0, points: 0, cs: 0, cg: 0 };
        }
        const sc = s.campeonatos[camp];

        s.jogos++;
        sc.jogos++;

        const isCasa = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
        const galoGols = isCasa ? parseInt(j.golsCasa) : parseInt(j.golsFora);
        const advGols = isCasa ? parseInt(j.golsFora) : parseInt(j.golsCasa);
        
        s.gm += galoGols; sc.gm += galoGols;
        s.gc += advGols; sc.gc += advGols;

        if (galoGols > advGols) { 
            s.v++; s.points += 3; 
            sc.v++; sc.points += 3;
        } else if (galoGols === advGols) { 
            s.e++; s.points += 1; 
            sc.e++; sc.points += 1;
        } else { 
            s.d++;
            sc.d++;
        }

        if (advGols === 0) { s.cs++; sc.cs++; }
        if (galoGols === 0) { s.cg++; sc.cg++; }
    });

    statsCache.atleticoTecnicos = Object.values(stats).map(s => ({
        ...s,
        aproveitamento: s.jogos > 0 ? ((s.points / (s.jogos * 3)) * 100).toFixed(2) : "0.00",
        mediaGM: s.jogos > 0 ? (s.gm / s.jogos).toFixed(2) : "0.00",
        mediaGC: s.jogos > 0 ? (s.gc / s.jogos).toFixed(2) : "0.00",
        saldo: s.gm - s.gc,
        campeonatos: Object.values(s.campeonatos).map(c => ({
            ...c,
            aproveitamento: c.jogos > 0 ? ((c.points / (c.jogos * 3)) * 100).toFixed(2) : "0.00",
            saldo: c.gm - c.gc
        }))
    }));

    return statsCache.atleticoTecnicos;
};

const renderAtleticoTecnicos = (container) => {
    const fTempDe = parseInt(document.getElementById('stt-filter-temporada-de')?.value) || 0;
    const fTempAte = parseInt(document.getElementById('stt-filter-temporada-ate')?.value) || 9999;

    // Inicializa os filtros multi-seleção ANTES da filtragem para que o estado padrão ('Todos') exista já na 1ª renderização
    const availableCamps = [...new Set(state.jogos.filter(j => {
        const anoJogo = parseInt(j.temporada || String(j.data || '').substring(0, 4)) || 0;
        return (fTempDe === 0 || anoJogo >= fTempDe) && (fTempAte === 9999 || anoJogo <= fTempAte);
    }).map(j => j.campeonato).filter(Boolean))].sort();
    initMultiSelect('stt-multi-campeonato', availableCamps, 'tec-campeonato', () => { state.atleTecPage = 1; renderAtleticoTecnicos(container); });

    const avTecs = [...new Set(state.jogos.map(j => j.tecnicoGalo))].filter(Boolean).sort();
    initMultiSelect('stt-multi-tecnico', avTecs, 'tec-tecnico', () => { state.atleTecPage = 1; renderAtleticoTecnicos(container); });

    const avTipos = [...new Set(state.competicoes.map(c => c.tipo))].filter(Boolean).sort();
    initMultiSelect('stt-multi-tipo', avTipos, 'tec-tipo', () => { state.atleTecPage = 1; renderAtleticoTecnicos(container); });

    // Bind inputs
    if (!container.dataset.tecBound) {
        ['stt-filter-temporada-de', 'stt-filter-temporada-ate'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                const onSeasonChange = () => {
                    state.atleTecPage = 1;
                    scheduleInputRender('stats-tecnicos', () => renderAtleticoTecnicos(container));
                };
                el.addEventListener('change', onSeasonChange);
                el.addEventListener('input', onSeasonChange);
            }
        });
        container.dataset.tecBound = 'true';
    }

    // Obtém filtros Multi
    const selectedCamps = state.statsMultiFilters['tec-campeonato'] ?? ['Todos'];
    const selectedTecnicos = state.statsMultiFilters['tec-tecnico'] ?? ['Todos'];
    const selectedTipos = state.statsMultiFilters['tec-tipo'] ?? ['Todos'];

    let tecnicos = [];

    // Recalcular com base nos filtros de jogos
    const tempStats = {};
    state.jogos.forEach(j => {
        const anoJogo = parseInt(j.temporada || String(j.data || '').substring(0, 4)) || 0;
        if (fTempDe > 0 && anoJogo < fTempDe) return;
        if (fTempAte < 9999 && anoJogo > fTempAte) return;
        
        // Filtro Campeonato
        const isCampSpecific = selectedCamps.length > 0 && !selectedCamps.includes('Todos');
        if (selectedCamps.length > 0 && !selectedCamps.includes(j.campeonato) && !selectedCamps.includes('Todos')) return;
        if (selectedCamps.length === 0) return;

        // Filtro Tipo (só aplica se não houver campeonato específico selecionado)
        if (!isCampSpecific) {
            const comp = state.competicoes.find(c => c.campeonato === j.campeonato);
            if (selectedTipos.length > 0 && !selectedTipos.includes(comp?.tipo) && !selectedTipos.includes('Todos')) return;
            if (selectedTipos.length === 0) return;
        }
        
        const tecnico = j.tecnicoGalo || 'N/I';
        if (!tempStats[tecnico]) tempStats[tecnico] = { nome: tecnico, jogos: 0, v: 0, e: 0, d: 0, gm: 0, gc: 0, points: 0, cs: 0, cg: 0, campeonatos: [] };
        
        const s = tempStats[tecnico];
        s.jogos++;
        const isCasa = isAtletico(j.casa);
        const galoGols = parseInt(isCasa ? j.golsCasa : j.golsFora) || 0;
        const advGols = parseInt(isCasa ? j.golsFora : j.golsCasa) || 0;
        s.gm += galoGols; s.gc += advGols;
        if (galoGols > advGols) { s.v++; s.points += 3; }
        else if (galoGols === advGols) { s.e++; s.points += 1; }
        else s.d++;
        if (advGols === 0) s.cs++;
        if (galoGols === 0) s.cg++;
    });
    tecnicos = Object.values(tempStats).map(s => ({
        ...s,
        aproveitamento: s.jogos > 0 ? ((s.points / (s.jogos * 3)) * 100).toFixed(2) : "0.00",
        saldo: s.gm - s.gc
    }));

    if (selectedTecnicos.length > 0 && !selectedTecnicos.includes('Todos')) {
        tecnicos = tecnicos.filter(t => selectedTecnicos.includes(t.nome));
    }
    if (selectedTecnicos.length === 0) tecnicos = [];

    // Aplicar Ordenação
    const sorted = sortInternal(tecnicos, 'table-atletico-tecnicos');
    
    // Se não houver ordenação manual, manter a padrão por jogos
    if (!state.sortConfig.column || state.sortConfig.tableId !== 'table-atletico-tecnicos') {
        sorted.sort((a, b) => b.jogos - a.jogos);
    }

    // Paginação
    const rowsPerPage = 20;
    const totalPages = Math.ceil(sorted.length / rowsPerPage);
    state.atleTecPage = Math.min(state.atleTecPage || 1, totalPages || 1);
    const start = (state.atleTecPage - 1) * rowsPerPage;
    const paginated = sorted.slice(start, start + rowsPerPage);

    const getSortIcon = (col) => {
        if (state.sortConfig.tableId === 'table-atletico-tecnicos' && state.sortConfig.column === col) {
            return state.sortConfig.direction === 'asc' ? '<i class="fas fa-sort-up"></i>' : '<i class="fas fa-sort-down"></i>';
        }
        return '<i class="fas fa-sort" style="opacity:0.3;"></i>';
    };

    container.innerHTML = `
        <table class="data-table" id="table-atletico-tecnicos" style="text-align:center;">
            <thead>
                <tr>
                    <th style="text-align:left; cursor:pointer;" onclick="sortTable(event, 'nome')">Técnico ${getSortIcon('nome')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'jogos')">J ${getSortIcon('jogos')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'v')">V ${getSortIcon('v')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'e')">E ${getSortIcon('e')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'd')">D ${getSortIcon('d')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gm')">GM ${getSortIcon('gm')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gc')">GC ${getSortIcon('gc')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'saldo')">SG ${getSortIcon('saldo')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'aproveitamento')">% ${getSortIcon('aproveitamento')}</th>
                    <th style="cursor:pointer; color:var(--primary-color);" onclick="sortTable(event, 'cs')" title="Clean Sheets">CS ${getSortIcon('cs')}</th>
                    <th style="cursor:pointer; color:#e67e22;" onclick="sortTable(event, 'cg')" title="Clean Goals">CG ${getSortIcon('cg')}</th>
                </tr>
            </thead>
            <tbody>
                ${paginated.map(t => `
                    <tr onclick="showAtleticoTecnicoDetail('${t.nome.replace(/'/g, "\\'")}', this)" style="cursor:pointer;">
                        <td style="text-align:left; font-weight:bold; color:var(--primary-color);">${t.nome}</td>
                        <td>${t.jogos}</td>
                        <td><span class="win-text">${t.v}</span></td>
                        <td><span class="draw-text">${t.e}</span></td>
                        <td><span class="loss-text">${t.d}</span></td>
                        <td>${t.gm}</td>
                        <td>${t.gc}</td>
                        <td style="font-weight:bold;">${t.saldo > 0 ? '+' : ''}${t.saldo}</td>
                        <td style="font-weight:bold;">${t.aproveitamento}%</td>
                        <td style="color:var(--primary-color); font-weight:bold;">${t.cs}</td>
                        <td style="color:#e67e22; font-weight:bold;">${t.cg}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        <div class="atle-tec-pagination">
            <button class="btn-secondary" ${state.atleTecPage === 1 ? 'disabled' : ''} onclick="state.atleTecPage--; renderEstatisticas();"><i class="fas fa-chevron-left"></i></button>
            <span>Página ${state.atleTecPage} de ${totalPages || 1}</span>
            <button class="btn-secondary" ${state.atleTecPage >= totalPages ? 'disabled' : ''} onclick="state.atleTecPage++; renderEstatisticas();"><i class="fas fa-chevron-right"></i></button>
        </div>
        ${renderTableLegend(['J', 'V', 'E', 'D', 'GM', 'GS', 'SG', 'Aprov', 'CS', 'CG'])}
    `;
};

const showAtleticoTecnicoDetail = (tecnicoNome, row) => {
    const existing = document.getElementById(`detail-ate-tec-${tecnicoNome.replace(/\s/g, '-')}`);
    if (existing) { existing.remove(); return; }
    
    // Fecha outros detalhes abertos
    document.querySelectorAll('.detail-row-tec').forEach(r => r.remove());

    const tecData = getAtleticoTecnicoStats().find(t => t.nome === tecnicoNome);
    if (!tecData) return;

    // Foto do técnico (Tenta achar no elenco, priorizando posição Técnico)
    const fallbackAvatar = 'https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp&f=y';
    const photoCandidates = findCoachPhotoCandidates(tecnicoNome);
    const preferredCandidate = photoCandidates.find(c => isUsableMediaSrc(c.foto)) || photoCandidates[0] || null;
    const rawPhoto = preferredCandidate?.foto || '';
    const photoUrl = isUsableMediaSrc(rawPhoto) ? rawPhoto : fallbackAvatar;
    const detailImgId = `detail-ate-tec-img-${normalizeString(tecnicoNome).replace(/[^a-z0-9]+/g, '-')}`;

    const detailHtml = `
        <tr class="detail-row-tec" id="detail-ate-tec-${tecnicoNome.replace(/\s/g, '-')}">
            <td colspan="11" style="padding:1.5rem;">
                <div style="display:flex; gap:2rem; flex-wrap:wrap;">
                    <div style="flex: 0 0 150px;">
                        <img id="${detailImgId}" src="${photoUrl}" onerror="this.src='${fallbackAvatar}'" style="width:150px; height:150px; border-radius:12px; object-fit:cover; border:3px solid var(--border-color); box-shadow:0 4px 10px rgba(0,0,0,0.1);">
                        <h4 style="margin-top:1rem; text-align:center; color:var(--text-main);">${tecnicoNome}</h4>
                    </div>
                    <div style="flex:1; min-width:300px;">
                        <h4 style="margin-bottom:1rem; color:var(--primary-color);">Desempenho por Campeonato</h4>
                        <table class="stats-table" style="font-size:0.9rem;">
                            <thead>
                                <tr>
                                    <th style="text-align:left;">Campeonato</th>
                                    <th>J</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GC</th><th>SG</th><th>%</th>
                                    <th style="color:var(--primary-color);">CS</th>
                                    <th style="color:#e67e22;">CG</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tecData.campeonatos.sort((a,b) => b.jogos - a.jogos).map(c => `
                                    <tr>
                                        <td style="text-align:left; color:var(--text-main);"><strong>${c.nome}</strong></td>
                                        <td style="color:var(--text-main);">${c.jogos}</td>
                                        <td><span class="win-text">${c.v}</span></td>
                                        <td><span class="draw-text">${c.e}</span></td>
                                        <td><span class="loss-text">${c.d}</span></td>
                                        <td style="color:var(--text-main);">${c.gm}</td>
                                        <td style="color:var(--text-main);">${c.gc}</td>
                                        <td style="color:var(--text-main);">${c.saldo > 0 ? '+' : ''}${c.saldo}</td>
                                        <td style="color:var(--text-main);"><strong>${c.aproveitamento}%</strong></td>
                                        <td style="color:var(--primary-color); font-weight:bold;">${c.cs}</td>
                                        <td style="color:#e67e22; font-weight:bold;">${c.cg}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', detailHtml);
    if (!isUsableMediaSrc(rawPhoto) && photoCandidates.length && window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) {
        const imgEl = document.getElementById(detailImgId);
        if (imgEl) void loadFirstUsableCoachPhoto(photoCandidates, [imgEl]);
    }
};

const renderStatsPorFase = (container) => {
    const fTempDe = parseInt(document.getElementById('spf-filter-temporada-de').value) || 0;
    const fTempAte = parseInt(document.getElementById('spf-filter-temporada-ate').value) || 9999;
    const fRodDe = parseInt(document.getElementById('spf-filter-rodada-de').value) || 0;
    const fRodAte = parseInt(document.getElementById('spf-filter-rodada-ate').value) || 999;

    // Obtém filtros Multi
    const selectedCamps = state.statsMultiFilters['fas-campeonato'] ?? ['Todos'];
    const selectedAdvs = state.statsMultiFilters['fas-adversario'] ?? ['Todos'];
    const selectedTipos = state.statsMultiFilters['fas-tipo'] ?? ['Todos'];

    const filteredJogos = state.jogos.filter(j => {
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        if (fTempDe > 0 && anoJogo < fTempDe) return false;
        if (fTempAte < 9999 && anoJogo > fTempAte) return false;
        
        // Filtro Campeonato
        const isCampSpecific = selectedCamps.length > 0 && !selectedCamps.includes('Todos');
        if (selectedCamps.length > 0 && !selectedCamps.includes(j.campeonato) && !selectedCamps.includes('Todos')) return false;
        if (selectedCamps.length === 0) return false;

        // Filtro Adversário
        if (selectedAdvs.length > 0 && !selectedAdvs.includes('Todos')) {
            if (!selectedAdvs.includes(j.casa) && !selectedAdvs.includes(j.fora)) return false;
        }
        if (selectedAdvs.length === 0) return false;

        // Filtro Tipo (Só aplica se não houver um campeonato específico selecionado)
        if (!isCampSpecific) {
            const comp = state.competicoes.find(c => c.campeonato === j.campeonato);
            if (selectedTipos.length > 0 && !selectedTipos.includes(comp?.tipo) && !selectedTipos.includes('Todos')) return false;
            if (selectedTipos.length === 0) return false;
        }
        
        const rodNum = parseInt(j.rodada?.replace(/\D/g, '')) || 0;
        if (fRodDe > 0 && rodNum < fRodDe) return false;
        if (fRodAte < 999 && rodNum > fRodAte) return false;
        
        return true;
    });

    const stats = {};
    filteredJogos.forEach(j => {
        const fase = j.rodada || 'Não Informada';
        if (!stats[fase]) {
            stats[fase] = { nome: fase, pontos: 0, jogos: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, cs: 0, cg: 0, order: parseInt(fase.replace(/\D/g, '')) || 999 };
        }
        
        const s = stats[fase];
        s.jogos++;
        
        const isCasa = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
        const galoGols = isCasa ? parseInt(j.golsCasa) : parseInt(j.golsFora);
        const advGols = isCasa ? parseInt(j.golsFora) : parseInt(j.golsCasa);
        
        s.gp += galoGols;
        s.gc += advGols;
        
        if (galoGols > advGols) { s.v++; s.pontos += 3; }
        else if (galoGols === advGols) { s.e++; s.pontos += 1; }
        else s.d++;

        if (advGols === 0) s.cs++;
        if (galoGols === 0) s.cg++;
    });

    // Setup Autocomplete e Filtros
    const availableCamps = [...new Set(state.jogos.filter(j => {
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        return (fTempDe === 0 || anoJogo >= fTempDe) && (fTempAte === 9999 || anoJogo <= fTempAte);
    }).map(j => j.campeonato))].sort();
    initMultiSelect('spf-multi-campeonato', availableCamps, 'fas-campeonato', () => renderStatsPorFase(container));

    const availableAdvs = [...new Set(state.adversarios.map(a => a.clube))].sort();
    initMultiSelect('spf-multi-adversario', availableAdvs, 'fas-adversario', () => renderStatsPorFase(container));

    const availableTipos = [...new Set(state.competicoes.map(c => c.tipo))].filter(Boolean).sort();
    initMultiSelect('spf-multi-tipo', availableTipos, 'fas-tipo', () => renderStatsPorFase(container));

    // Vincular eventos se necessário (apenas uma vez)
    if (!container.dataset.bound) {
        ['spf-filter-temporada-de', 'spf-filter-temporada-ate', 'spf-filter-rodada-de', 'spf-filter-rodada-ate'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                const schedulePhaseRender = () => scheduleInputRender('stats-por-fase', () => renderStatsPorFase(container));
                el.addEventListener('change', schedulePhaseRender);
                if (el.tagName === 'INPUT') el.addEventListener('input', schedulePhaseRender);
            }
        });
        container.dataset.bound = 'true';
    }

    let list = Object.values(stats);
    
    // Ordenação padrão por número da rodada se não houver ordenação ativa
    if (!state.sortConfig.column || state.sortConfig.tableId !== 'table-stats-fase') {
        list.sort((a, b) => a.order - b.order);
    } else {
        list = sortInternal(list, 'table-stats-fase');
    }

    const total = list.reduce((acc, c) => {
        acc.pontos += c.pontos; acc.jogos += c.jogos; acc.v += c.v; acc.e += c.e; acc.d += c.d; acc.gp += c.gp; acc.gc += c.gc;
        acc.cs += c.cs; acc.cg += c.cg;
        return acc;
    }, { nome: 'TOTAL', pontos: 0, jogos: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, cs: 0, cg: 0 });

    const getSortIcon = (col) => {
        if (state.sortConfig.tableId === 'table-stats-fase' && state.sortConfig.column === col) {
            return state.sortConfig.direction === 'asc' ? '<i class="fas fa-sort-up"></i>' : '<i class="fas fa-sort-down"></i>';
        }
        return '<i class="fas fa-sort" style="opacity:0.3;"></i>';
    };

    const calcRow = (s, isTotal = false) => {
        const sg = s.gp - s.gc;
        const aprove = s.jogos > 0 ? ((s.pontos / (s.jogos * 3)) * 100).toFixed(2) : "0.00";
        const mgm = s.jogos > 0 ? (s.gp / s.jogos).toFixed(2) : "0.00";
        const mgs = s.jogos > 0 ? (s.gc / s.jogos).toFixed(2) : "0.00";
        const style = isTotal ? 'class="total-row" style="background:var(--bg-highlight); color:var(--text-main); font-weight:bold; border-top:2px solid var(--border-color);"' : '';
        
        return `<tr ${style}>
            <td style="text-align:left;"><strong>${s.nome}</strong></td>
            <td>${s.jogos}</td>
            <td><span class="win-text">${s.v}</span></td>
            <td><span class="draw-text">${s.e}</span></td>
            <td><span class="loss-text">${s.d}</span></td>
            <td>${s.gp}</td>
            <td>${s.gc}</td>
            <td style="font-weight:bold;">${sg > 0 ? '+' : ''}${sg}</td>
            <td><strong>${aprove}%</strong></td>
            <td>${mgm}</td>
            <td>${mgs}</td>
            <td style="color:var(--primary-color); font-weight:bold;">${s.cs}</td>
            <td style="color:#e67e22; font-weight:bold;">${s.cg}</td>
        </tr>`;
    };

    container.innerHTML = `
        <table class="data-table" id="table-stats-fase" style="text-align:center;">
            <thead>
                <tr>
                    <th style="text-align:left; cursor:pointer;" onclick="sortTable(event, 'nome')">Fase / Rodada ${getSortIcon('nome')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'jogos')">J ${getSortIcon('jogos')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'v')">V ${getSortIcon('v')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'e')">E ${getSortIcon('e')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'd')">D ${getSortIcon('d')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gp')">GP ${getSortIcon('gp')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gc')">GC ${getSortIcon('gc')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'sg')">SG ${getSortIcon('sg')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'aproveitamento')">% ${getSortIcon('aproveitamento')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'mgm')">MGm ${getSortIcon('mgm')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'mgs')">MGs ${getSortIcon('mgs')}</th>
                    <th style="cursor:pointer; color:var(--primary-color);" onclick="sortTable(event, 'cs')" title="Clean Sheets">CS ${getSortIcon('cs')}</th>
                    <th style="cursor:pointer; color:#e67e22;" onclick="sortTable(event, 'cg')" title="Clean Goals">CG ${getSortIcon('cg')}</th>
                </tr>
            </thead>
            <tbody>
                ${list.map(s => calcRow(s)).join('')}
                ${list.length > 0 ? calcRow(total, true) : '<tr><td colspan="13">Nenhum dado encontrado</td></tr>'}
            </tbody>
        </table>
        ${renderTableLegend(['J', 'V', 'E', 'D', 'GP', 'GC', 'SG', '%', 'MGm', 'MGs', 'CS', 'CG'])}
    `;

    renderStatsPorFaseCharts(list);
};

let chartStatsAprovFase = null;
let chartStatsGolsMarcadosFase = null;
let chartStatsGolsSofridosFase = null;

const renderStatsPorFaseCharts = (data) => {
    if (chartStatsAprovFase) chartStatsAprovFase.destroy();
    if (chartStatsGolsMarcadosFase) chartStatsGolsMarcadosFase.destroy();
    if (chartStatsGolsSofridosFase) chartStatsGolsSofridosFase.destroy();

    const labels = data.map(d => d.nome);
    const aproveData = data.map(d => parseFloat(((d.pontos / (d.jogos * 3)) * 100).toFixed(1)));
    const gpData = data.map(d => d.gp);
    const gcData = data.map(d => d.gc);

    const ctxAprov = document.getElementById('chart-spf-aproveitamento')?.getContext('2d');
    if (ctxAprov) {
        chartStatsAprovFase = new Chart(ctxAprov, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Aproveitamento (%)',
                    data: aproveData,
                    backgroundColor: 'rgba(212, 175, 55, 0.7)',
                    borderColor: 'rgba(212, 175, 55, 1)',
                    borderWidth: 1,
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, max: 100 } }
            }
        });
    }

    // Gols Marcados
    const ctxGM = document.getElementById('chart-spf-gols-marcados')?.getContext('2d');
    if (ctxGM) {
        chartStatsGolsMarcadosFase = new Chart(ctxGM, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Gols Marcados',
                    data: gpData,
                    backgroundColor: 'rgba(46, 204, 113, 0.7)',
                    borderRadius: 4
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
        });
    }

    // Gols Sofridos
    const ctxGC = document.getElementById('chart-spf-gols-sofridos')?.getContext('2d');
    if (ctxGC) {
        chartStatsGolsSofridosFase = new Chart(ctxGC, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Gols Sofridos',
                    data: gcData,
                    backgroundColor: 'rgba(231, 76, 60, 0.7)',
                    borderRadius: 4
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
        });
    }
};

const renderStatsColetivas = (container) => {
    const fTempDe = parseInt(document.getElementById('stc-filter-temporada-de').value) || 0;
    const fTempAte = parseInt(document.getElementById('stc-filter-temporada-ate').value) || 9999;
    const mandante = document.getElementById('stc-filter-mandante')?.value || '';
    populateFilter('stc-filter-estadio', state.jogos.map(j => j.estadio).filter(Boolean));
    const estadioSelect = document.getElementById('stc-filter-estadio');
    if (estadioSelect?.options.length) estadioSelect.options[0].textContent = 'Todos';
    const estadio = estadioSelect?.value || '';

    // Obtém filtros multi
    const selectedCamps = state.statsMultiFilters['col-campeonato'] ?? ['Todos'];
    const selectedTecnicos = state.statsMultiFilters['col-tecnico'] ?? ['Todos'];
    const selectedTipos = state.statsMultiFilters['col-tipo'] ?? ['Todos'];

    const filteredJogos = state.jogos.filter(j => {
        if (mandante === 'Atlético' && !isAtletico(j.casa)) return false;
        if (mandante === 'Adversários' && !isAtletico(j.fora)) return false;
        if (estadio && j.estadio !== estadio) return false;
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        if (fTempDe > 0 && anoJogo < fTempDe) return false;
        if (fTempAte < 9999 && anoJogo > fTempAte) return false;
        
        // Filtro Campeonato
        const isCampSpecific = selectedCamps.length > 0 && !selectedCamps.includes('Todos');
        if (selectedCamps.length > 0 && !selectedCamps.includes(j.campeonato) && !selectedCamps.includes('Todos')) return false;
        if (selectedCamps.length === 0) return false;

        // Filtro Técnico
        if (selectedTecnicos.length > 0 && !selectedTecnicos.includes(j.tecnicoGalo) && !selectedTecnicos.includes('Todos')) return false;
        if (selectedTecnicos.length === 0) return false;

        // Filtro Tipo (Só aplica se não houver um campeonato específico selecionado)
        if (!isCampSpecific) {
            const comp = state.competicoes.find(c => c.campeonato === j.campeonato);
            if (selectedTipos.length > 0 && !selectedTipos.includes(comp?.tipo) && !selectedTipos.includes('Todos')) return false;
            if (selectedTipos.length === 0) return false;
        }
        return true;
    });

    // Bind listeners
    if (!container.dataset.boundColetivas) {
        ['stc-filter-temporada-de', 'stc-filter-temporada-ate', 'stc-filter-mandante', 'stc-filter-estadio'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => renderStatsColetivas(container));
        });
        container.dataset.boundColetivas = 'true';
    }

    // Inicializa Filtros
    const availableCamps = [...new Set(state.jogos.filter(j => {
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        return (fTempDe === 0 || anoJogo >= fTempDe) && (fTempAte === 9999 || anoJogo <= fTempAte);
    }).map(j => j.campeonato))].sort();
    initMultiSelect('stc-multi-campeonato', availableCamps, 'col-campeonato', () => renderStatsColetivas(container));

    const availableTecnicos = [...new Set(state.jogos.map(j => j.tecnicoGalo))].filter(Boolean).sort();
    initMultiSelect('stc-multi-tecnico', availableTecnicos, 'col-tecnico', () => renderStatsColetivas(container));

    const availableTipos = [...new Set(state.competicoes.map(c => c.tipo))].filter(Boolean).sort();
    initMultiSelect('stc-multi-tipo', availableTipos, 'col-tipo', () => renderStatsColetivas(container));

    const stats = {};
    const seasonStats = {};
    filteredJogos.forEach(j => {
        const season = String(j.temporada || j.data.substring(0, 4));
        for (const [groups, key] of [[stats, j.campeonato], [seasonStats, season]]) {
        if (!groups[key]) groups[key] = { nome: key, pontos: 0, jogos: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, yellowAtl: 0, redAtl: 0, yellowAdv: 0, redAdv: 0, cs: 0, cg: 0 };
        const s = groups[key];
        s.jogos++;
        
        const galoGols = j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? parseInt(j.golsCasa) : parseInt(j.golsFora);
        const advGols = j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? parseInt(j.golsFora) : parseInt(j.golsCasa);
        
        s.gp += galoGols;
        s.gc += advGols;
        
        if (galoGols > advGols) { s.v++; s.pontos += 3; }
        else if (galoGols === advGols) { s.e++; s.pontos += 1; }
        else s.d++;

        // Clean Sheets & Clean Goals
        if (advGols === 0) s.cs++;
        if (galoGols === 0) s.cg++;

        (j.cartoesGalo || []).forEach(c => { s.yellowAtl += parseInt(c.amarelo || 0); s.redAtl += parseInt(c.red || 0); });
        (j.cartoesAdv || []).forEach(c => { s.yellowAdv += parseInt(c.amarelo || 0); s.redAdv += parseInt(c.red || 0); });
        }
    });

    for (const s of [...Object.values(stats), ...Object.values(seasonStats)]) {
        s.sg = s.gp - s.gc;
        s.mgm = s.jogos > 0 ? s.gp / s.jogos : 0;
        s.mgs = s.jogos > 0 ? s.gc / s.jogos : 0;
        s.aproveitamento = s.jogos > 0 ? ((s.pontos / (s.jogos * 3)) * 100).toFixed(2) : "0.00";
    }

    let list = Object.values(stats);
    
    // Aplicar Ordenação
    if (state.sortConfig.tableId === 'table-stats-coletivas') {
        list = sortInternal(list, 'table-stats-coletivas');
    } else {
        list.sort((a,b) => b.pontos - a.pontos || b.gp - a.gp);
    }

    const total = list.reduce((acc, c) => {
        acc.pontos += c.pontos; acc.jogos += c.jogos; acc.v += c.v; acc.e += c.e; acc.d += c.d; acc.gp += c.gp; acc.gc += c.gc;
        acc.yellowAtl += c.yellowAtl; acc.redAtl += c.redAtl; acc.yellowAdv += c.yellowAdv; acc.redAdv += c.redAdv;
        acc.cs += c.cs; acc.cg += c.cg;
        return acc;
    }, { nome: 'TOTAL', pontos: 0, jogos: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, yellowAtl: 0, redAtl: 0, yellowAdv: 0, redAdv: 0, cs: 0, cg: 0 });
    total.aproveitamento = total.jogos > 0 ? ((total.pontos / (total.jogos * 3)) * 100).toFixed(2) : "0.00";

    const calcRow = (s, isTotal = false) => {
        const sg = s.gp - s.gc;
        const mgm = s.jogos > 0 ? (s.gp / s.jogos).toFixed(2) : "0.00";
        const mgs = s.jogos > 0 ? (s.gc / s.jogos).toFixed(2) : "0.00";
        const style = isTotal ? 'class="total-row" style="background:var(--bg-highlight); color:var(--text-main); font-weight:bold; border-top:2px solid var(--border-color);"' : '';
        return `<tr ${style}><td style="text-align:left;"><strong>${s.nome}</strong></td><td>${s.pontos}</td><td>${s.jogos}</td><td>${s.v}</td><td>${s.e}</td><td>${s.d}</td><td>${s.gp}</td><td>${s.gc}</td><td>${sg}</td><td>${s.aproveitamento}%</td><td>${mgm}</td><td>${mgs}</td><td style="color:var(--primary-color); font-weight:bold;">${s.cs}</td><td style="color:#e67e22; font-weight:bold;">${s.cg}</td><td style="color:#f39c12;">${s.yellowAtl}</td><td style="color:#e74c3c;">${s.redAtl}</td><td style="color:#f39c12; border-left:1px solid #eee;">${s.yellowAdv}</td><td style="color:#e74c3c;">${s.redAdv}</td></tr>`;
    };

    const renderCollectiveTable = (rows, tableId, label) => {
        const list = rows;
        const getSortIcon = col => {
            if (state.sortConfig.tableId === tableId && state.sortConfig.column === col) {
                return state.sortConfig.direction === 'asc' ? '<i class="fas fa-sort-up"></i>' : '<i class="fas fa-sort-down"></i>';
            }
            return '<i class="fas fa-sort" style="opacity:0.3;"></i>';
        };
        return `
        <table class="data-table" id="${tableId}" style="text-align:center;">
            <thead>
                <tr>
                    <th style="text-align:left; cursor:pointer;" onclick="sortTable(event, 'nome')">${label} ${getSortIcon('nome')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'pontos')">Pts ${getSortIcon('pontos')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'jogos')">J ${getSortIcon('jogos')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'v')">V ${getSortIcon('v')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'e')">E ${getSortIcon('e')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'd')">D ${getSortIcon('d')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gp')">GP ${getSortIcon('gp')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'gc')">GC ${getSortIcon('gc')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'sg')">SG ${getSortIcon('sg')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'aproveitamento')">% ${getSortIcon('aproveitamento')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'mgm')">MGm ${getSortIcon('mgm')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'mgs')">MGs ${getSortIcon('mgs')}</th>
                    <th style="cursor:pointer; color:var(--primary-color);" onclick="sortTable(event, 'cs')" title="Clean Sheets">CS ${getSortIcon('cs')}</th>
                    <th style="cursor:pointer; color:#e67e22;" onclick="sortTable(event, 'cg')" title="Clean Goals">CG ${getSortIcon('cg')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'yellowAtl')" title="Amarelos Galo">CA(G) ${getSortIcon('yellowAtl')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'redAtl')" title="Vermelhos Galo">CV(G) ${getSortIcon('redAtl')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'yellowAdv')" title="Amarelos Adv">CA(A) ${getSortIcon('yellowAdv')}</th>
                    <th style="cursor:pointer;" onclick="sortTable(event, 'redAdv')" title="Vermelhos Adv">CV(A) ${getSortIcon('redAdv')}</th>
                </tr>
            </thead>
            <tbody>
                ${list.map(s => calcRow(s)).join('')}
                ${list.length > 0 ? calcRow(total, true) : '<tr><td colspan="18">Nenhum dado filtrado</td></tr>'}
            </tbody>
        </table>
        ${renderTableLegend(['Pts', 'J', 'V', 'E', 'D', 'GP', 'GC', 'SG', 'MGm', 'MGs', 'CS', 'CG', 'CA(G)', 'CV(G)', 'CA(A)', 'CV(A)'])}
    `;
    };
    let seasons = Object.values(seasonStats);
    seasons = state.sortConfig.tableId === 'table-stats-temporadas'
        ? sortInternal(seasons, 'table-stats-temporadas')
        : seasons.sort((a, b) => Number(b.nome) - Number(a.nome));
    container.innerHTML = renderCollectiveTable(seasons, 'table-stats-temporadas', 'Temporada')
        + '<div style="margin-top:2rem;"></div>'
        + renderCollectiveTable(list, 'table-stats-coletivas', 'Campeonato');

    // Render Charts
    renderGoalDistributionCharts(filteredJogos);
};

let goalsMarkedChart = null;
let goalsConcededChart = null;

const renderGoalDistributionCharts = debounce((filteredJogos) => {
    const bins = ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90"];
    const gmData = [0, 0, 0, 0, 0, 0];
    const gsData = [0, 0, 0, 0, 0, 0];

    filteredJogos.forEach(j => {
        j.lineupGalo?.forEach(l => {
            // Processing Gols Marcados (GM)
            if (l.golsCount > 0 && l.golsMin) {
                l.golsMin.forEach((m, idx) => {
                    let min = parseInt(m);
                    if (isNaN(min)) return;
                    
                    const tempo = parseInt(l.golsTempo?.[idx] || 1);
                    if (tempo === 2) min += 45; // Ex: 15' 2T = 60'
                    
                    const binIdx = Math.min(Math.floor((min - 1) / 15), 5);
                    if (binIdx >= 0) gmData[binIdx]++;
                });
            }

            // Processing Gols Sofridos (GS)
            if (l.gsCount > 0 && l.gsMin) {
                l.gsMin.forEach((m, idx) => {
                    let min = parseInt(m);
                    if (isNaN(min)) return;
                    
                    const tempo = parseInt(l.gsTempo?.[idx] || 1);
                    if (tempo === 2) min += 45; // Ex: 15' 2T = 60'
                    
                    const binIdx = Math.min(Math.floor((min - 1) / 15), 5);
                    if (binIdx >= 0) gsData[binIdx]++;
                });
            }
        });
    });

    const createChart = (id, label, data, color, existingChart) => {
        const ctx = document.getElementById(id);
        if (!ctx) return null;
        if (existingChart) existingChart.destroy();
        
        return new Chart(ctx, {
            type: 'bar',
            data: {
                labels: bins,
                datasets: [{
                    label: label,
                    data: data,
                    backgroundColor: color,
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { display: false }, title: { display: true, text: label, font: { size: 16 } } },
                scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
            }
        });
    };

    goalsMarkedChart = createChart('chart-goals-marked', 'Gols Marcados por Minuto', gmData, 'rgba(46, 204, 113, 0.7)', goalsMarkedChart);
    goalsConcededChart = createChart('chart-goals-conceded', 'Gols Sofridos por Minuto', gsData, 'rgba(231, 76, 60, 0.7)', goalsConcededChart);
}, 300);

const renderStatsIndividuais = (container) => {
    const fTempDe = parseInt(document.getElementById('sti-filter-temporada-de').value) || 0;
    const fTempAte = parseInt(document.getElementById('sti-filter-temporada-ate').value) || 9999;

    // Obtém filtros Multi
    const selectedCamps = state.statsMultiFilters['ind-campeonato'] ?? ['Todos'];
    const selectedJogadores = state.statsMultiFilters['ind-jogador'] ?? ['Todos'];
    const selectedPosicoes = state.statsMultiFilters['ind-posicao'] ?? ['Todos'];
    const selectedTipos = state.statsMultiFilters['ind-tipo'] ?? ['Todos'];

    const stats = {};
    state.jogos.forEach(j => {
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        if (fTempDe > 0 && anoJogo < fTempDe) return;
        if (fTempAte < 9999 && anoJogo > fTempAte) return;
        
        // Filtro Campeonato
        const isCampSpecific = selectedCamps.length > 0 && !selectedCamps.includes('Todos');
        if (selectedCamps.length > 0 && !selectedCamps.includes(j.campeonato) && !selectedCamps.includes('Todos')) return;
        if (selectedCamps.length === 0) return;

        // Filtro Tipo (Só aplica se não houver um campeonato específico selecionado)
        if (!isCampSpecific) {
            const comp = state.competicoes.find(c => c.campeonato === j.campeonato);
            if (selectedTipos.length > 0 && !selectedTipos.includes(comp?.tipo) && !selectedTipos.includes('Todos')) return;
            if (selectedTipos.length === 0) return;
        }

        j.lineupGalo?.forEach(l => {
            const idJogador = getGamePlayerGlobalId(l);
            if (!idJogador) return;
            const player = getPlayerByGlobalId(idJogador, j.temporada);
            if (!stats[idJogador]) stats[idJogador] = { idJogador, nome: player?.nome_guerra || l.jogador || 'Jogador', foto: player?.foto || l.foto, posicao: player?.posicao || l.posicao, jogos: 0, v: 0, d: 0, gols: 0, gs: 0, yellow: 0, red: 0, pontos: 0, cs: 0 };
            
            const s = stats[idJogador];
            s.jogos++;
            s.gols += parseInt(l.golsCount || 0);
            s.gs += parseInt(l.gsCount || 0);

            const galoGols = (j.casa === 'Atlético' || j.casa === 'Atlético-MG') ? parseInt(j.golsCasa) : parseInt(j.golsFora);
            const advGols = (j.casa === 'Atlético' || j.casa === 'Atlético-MG') ? parseInt(j.golsFora) : parseInt(j.golsCasa);
            
            if (advGols === 0) s.cs++;
            
            if (galoGols > advGols) { s.v++; s.pontos += 3; }
            else if (galoGols < advGols) s.d++;
            else s.pontos += 1;
        });

        j.cartoesGalo?.forEach(c => {
             const idJogador = getGamePlayerGlobalId(c);
             if (idJogador && stats[idJogador]) {
                 stats[idJogador].yellow += parseInt(c.amarelo || 0);
                 stats[idJogador].red += parseInt(c.red || 0);
             }
        });
    });

    let list = Object.values(stats);
    if (selectedJogadores.length > 0 && !selectedJogadores.includes('Todos')) {
        list = list.filter(l => selectedJogadores.includes(l.nome));
    } else if (selectedJogadores.length === 0) {
        list = [];
    }

    if (selectedPosicoes.length > 0 && !selectedPosicoes.includes('Todos')) {
        list = list.filter(l => selectedPosicoes.includes(l.posicao));
    } else if (selectedPosicoes.length === 0) {
        list = [];
    }

    // Cascading Filter Logic
    const availableJogadores = (fTempDe > 0 || fTempAte < 9999)
        ? state.jogadores.filter(p => {
            const anoJ = parseInt(p.temporada) || 0;
            return (fTempDe === 0 || anoJ >= fTempDe) && (fTempAte === 9999 || anoJ <= fTempAte);
        })
        : state.jogadores;
        
    const filteredForCamps = state.jogos.filter(j => {
        const anoJogo = parseInt(j.temporada || j.data.substring(0, 4)) || 0;
        return (fTempDe === 0 || anoJogo >= fTempDe) && (fTempAte === 9999 || anoJogo <= fTempAte);
    });
    
    // Bind events
    if (!container.dataset.indBound) {
        ['sti-filter-temporada-de', 'sti-filter-temporada-ate'].forEach(id => {
            const el = document.getElementById(id);
            if(el) el.addEventListener('change', () => renderStatsIndividuais(container));
        });
        container.dataset.indBound = 'true';
    }

    // Inicializa Filtros
    initMultiSelect('sti-multi-campeonato', [...new Set(filteredForCamps.map(j => j.campeonato))].sort(), 'ind-campeonato', () => renderStatsIndividuais(container));
    initMultiSelect('sti-multi-jogador', [...new Set(availableJogadores.map(p => p.nome_guerra))].sort(), 'ind-jogador', () => renderStatsIndividuais(container));
    initMultiSelect('sti-multi-posicao', [...new Set(state.jogadores.map(p => p.posicao))].filter(Boolean), 'ind-posicao', () => renderStatsIndividuais(container));
    initMultiSelect('sti-multi-tipo', [...new Set(state.competicoes.map(c => c.tipo))].filter(Boolean).sort(), 'ind-tipo', () => renderStatsIndividuais(container));

    container.innerHTML = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Foto</th>
                    <th>Jogador <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Posição <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Jogos <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Gols <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Vitórias <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Derrotas <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th>Aprov. <i class="fas fa-sort" style="font-size:0.7rem; opacity:0.5;"></i></th>
                    <th style="color:var(--primary-color);" title="Clean Sheets">CS</th>
                </tr>
            </thead>
            <tbody>
                ${list.sort((a,b) => b.jogos - a.jogos).map(s => {
                    const aprove = s.jogos > 0 ? ((s.pontos / (s.jogos * 3)) * 100).toFixed(2) : "0.00";
                    return `
                        <tr onclick="showPlayerDetail(${getPlayerByGlobalId(s.idJogador)?.id}, event)" style="cursor:pointer;">
                            <td><img src="${s.foto}" class="mini-foto" style="width:35px; height:35px; border-radius:50%; object-fit:cover; border:1px solid #eee;"></td>
                            <td><strong>${s.nome}</strong></td>
                            <td>${s.posicao}</td>
                            <td>${s.jogos}</td>
                            <td>${s.gols}</td>
                            <td><span class="win-text">${s.v}</span></td>
                            <td><span class="loss-text">${s.d}</span></td>
                            <td>${aprove}%</td>
                            <td style="color:var(--primary-color); font-weight:bold;">${s.cs > 0 ? s.cs : '-'}</td>
                        </tr>
                    `;
                }).join('')}
            </tbody>
        </table>
        ${renderTableLegend(['J', 'CS', 'Aprov'])}
    `;
};

const editJogo = (id) => {
    if (!requireAdmin('Apenas o administrador pode editar jogos.')) return;
    renderNovoJogoPage(state.jogos.find(j => j.id === id));
};
const deleteJogo = async (id) => {
    if (!requireAdmin('Apenas o administrador pode excluir jogos.')) return;

    if (confirm('Excluir jogo?')) {
        try {
            if (supabaseClient) {
                const { error } = await supabaseClient.from('jogos').delete().eq('id', id);
                if (error) throw error;
            }
            state.jogos = state.jogos.filter(j => j.id !== id);
            markTableDataChanged('jogos');
            void saveTableSnapshotToCache('jogos');
            renderJogos();
            showToast('Jogo excluído com sucesso!', 'success');
        } catch (e) {
            console.error(e);
            showToast('Erro ao excluir do banco de dados.');
        }
    }
};

const validateBlock = (n) => {
    const block = document.getElementById(`block-${n}`);
    if (!block) return true;
    
    // Select both inputs and selects that are required
    const inputs = block.querySelectorAll('input[required], select[required], textarea[required]');
    let valid = true;

    inputs.forEach(inp => {
        // Skip disabled inputs (like when N/I is checked)
        if (inp.disabled) {
            inp.classList.remove('invalid');
            return;
        }

        const val = inp.value ? inp.value.trim() : '';
        if (val === '' || val === 'Selecione...') {
            inp.classList.add('invalid');
            if (!inp.dataset.invalidClearBound) {
                const clearInvalid = () => {
                    const currentVal = inp.value ? inp.value.trim() : '';
                    if (inp.disabled || (currentVal !== '' && currentVal !== 'Selecione...')) {
                        inp.classList.remove('invalid');
                    }
                };
                inp.addEventListener('input', clearInvalid);
                inp.addEventListener('change', clearInvalid);
                inp.dataset.invalidClearBound = 'true';
            }
            valid = false;
        } else {
            inp.classList.remove('invalid');
        }
    });

    if (!valid) {
        showToast('Por favor, preencha todos os campos obrigatórios marcados em vermelho.', 'error');
        // Scroll to the first invalid element
        const firstInvalid = block.querySelector('.invalid');
        if (firstInvalid) {
            firstInvalid.focus();
            firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }
    return valid;
};

const shouldSkipPenaltyBlock = () => {
    const temporada = Number.parseInt(document.getElementById('game-temporada')?.value, 10);
    const campeonato = normalizeString(document.getElementById('game-campeonato')?.value);
    const rodada = Number.parseInt(document.querySelector('[name="rodada"]')?.value, 10);
    const isBrasileirao = campeonato === 'brasileiro' || campeonato.includes('campeonato brasileiro');
    const isBrasileiraoFrom2003 = temporada >= 2003 && isBrasileirao;
    const isBrasileiroSerieB = /^brasileiro\s*-\s*serie b$/.test(campeonato);
    const isMineiroFirstPhase = campeonato.includes('mineiro') && rodada >= 1 && rodada <= 11;
    return isBrasileiraoFrom2003 || isBrasileiroSerieB || isMineiroFirstPhase;
};

const nextBlock = (n) => {
    const current = parseInt(document.querySelector('.form-block.active').id.split('-')[1]);
    // A etapa 0 (CSV) não tem campos required; o processamento valida o conteúdo.
    if (n > current && current > 0 && !validateBlock(current)) return;

    // O Brasileirão desde 2003, a Série B e a primeira fase do Mineiro não têm pênaltis.
    // Faz o salto nas duas direções para que o fluxo permaneça consistente.
    if (shouldSkipPenaltyBlock()) {
        if (current === 2 && n === 3) n = 4;
        if (current === 4 && n === 3) n = 2;
    }

    const target = document.getElementById(`block-${n}`);
    if (!target) return;
    
    document.querySelectorAll('.form-block').forEach(b => b.classList.remove('active'));
    target.classList.add('active');
    window.scrollTo(0,0);
    maybePromptCsvMissingForBlock(n);
};

// Também aceita o atalho quando não há um campo focado, como acontece em uma
// etapa de cartões vazia. Eventos originados dentro do formulário já são
// tratados pelo listener do próprio formulário e não passam por este caminho.
document.addEventListener('keydown', event => {
    if (!event.ctrlKey || event.key !== 'Enter') return;

    const form = document.getElementById('multi-step-form');
    const jogoSection = document.getElementById('novo-jogo-section');
    const popupAberto = document.querySelector('#quick-add-modal, .modal-overlay');
    if (!form || jogoSection?.classList.contains('hidden') || popupAberto) return;
    if (event.target instanceof Element && form.contains(event.target)) return;

    const activeBlock = form.querySelector('.form-block.active');
    const currentBlock = Number.parseInt(activeBlock?.id.split('-')[1], 10);
    if (Number.isNaN(currentBlock)) return;

    event.preventDefault();
    if (currentBlock === 0) {
        applyGameCsvImportAndAdvance();
        return;
    }
    if (currentBlock < 5) nextBlock(currentBlock + 1);
    else saveNewJogo();
});

// CADASTROS COMMON
const deleteItem = async (tab, id) => {
    if (!requireAdmin('Apenas o administrador pode excluir registros.')) return;

    if (state.isFormActive) {
        showToast('Não é permitido excluir registros enquanto um formulário de jogo está aberto. Salve ou cancele o jogo primeiro.', 'error');
        return;
    }
    if (confirm('Excluir registro?')) {
        try {
            if (supabaseClient) {
                const { error } = await supabaseClient.from(tab).delete().eq('id', id);
                if (error) throw error;
            }
            state[tab] = state[tab].filter(i => i.id !== id);
            markTableDataChanged(tab);
            void saveTableSnapshotToCache(tab);
            renderTab(tab);
            showToast('Registro excluído com sucesso!', 'success');
        } catch (e) {
            console.error(e);
            showToast('Erro ao excluir do banco de dados.');
        }
    }
};
const prepareEdit = async (tab, id) => {
    if (!requireAdmin('Apenas o administrador pode editar registros.')) return;

    // Garante que uma edição sem troca de imagem conserve a mídia original.
    if (window.EstatleticoSync?.MEDIA_COLUMN[tab]) await requestMedia(tab, id);
    state.editingId = id; renderTab(tab); 
    let item = state[tab].find(i => i.id === id); 
    if (tab === 'jogadores') {
        const nome = item.nome_completo.toLowerCase();
        const others = state.jogadores.filter(j => j.nome_completo.toLowerCase() === nome);

        // Função auxiliar: melhor valor entre todos os registros do jogador
        const getBest = (field, defaults = []) => {
            const nonDefault = others.find(m => {
                const v = m[field];
                return v !== undefined && v !== null && v !== '' &&
                       v !== 'https://via.placeholder.com/40' &&
                       !defaults.map(d => d.toLowerCase()).includes(String(v).toLowerCase().trim());
            });
            return nonDefault ? nonDefault[field] : (item[field] || '');
        };

        item = {
            ...item,
            foto: item.foto,
            nacionalidade: getBest('nacionalidade', ['brasil']),
            nome_guerra: getBest('nome_guerra'),
            nascimento: getBest('nascimento'),
            observacao: getBest('observacao'),
        };
    }
    const form = document.querySelector(`#form-${tab}`); 
    if(!form) return; 
    Array.from(form.elements).forEach(inp => { 
        if (inp.name && inp.name !== 'foto') { 
            if (inp.type === 'checkbox') inp.checked = item[inp.name] || false; 
            else inp.value = item[inp.name] !== undefined && item[inp.name] !== null ? item[inp.name] : ''; 
        } 
    });
    // Preenche a imagem manualmente pois foto/escudo são inputs ocultos.
    const imageField = tab === 'adversarios' ? 'escudo' : 'foto';
    const imageInput = form.querySelector(`[name="${imageField}"]`);
    const pasteAreaMap = {
        adversarios: 'paste-area-adversario',
        estadios: 'paste-area-estadio',
        arbitros: 'paste-area-arbitro',
        jogadores: 'paste-area-jogador'
    };
    const pasteArea = document.getElementById(pasteAreaMap[tab] || 'paste-area-jogador');
    const image = item[imageField];
    if (imageInput && image && !image.includes('via.placeholder.com')) {
        imageInput.value = image;
        if (pasteArea) pasteArea.innerHTML = `<img src="${image}" style="max-height:80px;">`;
    }
    window.scrollTo(0,0); 
};
const handleSearch = (tab) => {
    const search = document.getElementById('search-input');
    if (!search) return;

    search.addEventListener('input', (event) => {
        const query = event.target.value;
        if (tab === 'jogadores') {
            state.cadastroJogadoresFilters.search = query;
            scheduleInputRender(`cadastro-search-${tab}`, () => {
                updateCadastroJogadoresList();
            });
            return;
        }
        scheduleInputRender(`cadastro-search-${tab}`, () => {
            const tbody = document.getElementById(`table-body-${tab}`);
            if (tbody) {
                tbody.innerHTML = renderTableRows(tab, query);
                hydrateCadastroMediaImages(tbody);
            }
        });
    });
};
// Leva o foco ao botão de salvar: basta dar Enter.
// Se o usuário já saiu do elemento de origem, o foco dele é respeitado.
const focusSaveButtonFrom = (origin) => {
    if (!origin || document.activeElement !== origin) return;
    const saveButton = origin.closest('form')?.querySelector('button[type="submit"]')
        || origin.closest('#quick-add-modal')?.querySelector('.flex-end .btn-primary');
    saveButton?.focus();
};
const setupPasteHandler = (areaId, inputId) => {
    const area = document.getElementById(areaId); const input = document.getElementById(inputId);
    if(!area || !input) return;
    area.tabIndex = 0;
    area.addEventListener('paste', async (e) => {
        const item = Array.from(e.clipboardData.items).find(i => i.type.startsWith('image/'));
        if (item) {
            const r = new FileReader();
            r.onload = async (ev) => {
                const compressed = await compressImage(ev.target.result);
                input.value = compressed;
                area.innerHTML = `<img src="${compressed}" style="max-height:80px;">`;
                focusSaveButtonFrom(area);
            };
            r.readAsDataURL(item.getAsFile());
        }
    });
};
const normalizeStr = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const setupAutofillHandler = () => {
    const nameInp = document.getElementById('input-nome-completo');
    if (!nameInp) return;
    let lookupTimer;
    let lookupVersion = 0;
    let focoDirecionado = false;
    const fields = {
        nome_guerra: document.getElementById('input-nome-guerra'),
        posicao: document.getElementById('input-posicao'),
        nacionalidade: document.getElementById('input-nacionalidade'),
        nascimento: document.getElementById('input-nascimento'),
        foto: document.getElementById('foto-input-jogador')
    };
    // "Brasil" é o valor inicial do formulário, não uma escolha já feita.
    // Assim, um cadastro existente de jogador estrangeiro continua trazendo
    // sua nacionalidade corretamente.
    if (fields.nacionalidade?.value === 'Brasil') {
        fields.nacionalidade.dataset.autofillApplied = 'true';
    }

    // Um retorno lento do banco nunca pode substituir uma escolha que o
    // usuário já fez enquanto a busca estava em andamento.
    Object.values(fields).filter(Boolean).forEach(field => {
        field.addEventListener('input', () => { field.dataset.autofillDirty = 'true'; });
        field.addEventListener('change', () => { field.dataset.autofillDirty = 'true'; });
    });
    document.getElementById('paste-area-jogador')?.addEventListener('paste', () => {
        if (fields.foto) fields.foto.dataset.autofillDirty = 'true';
    });

    const canFill = (field, value) => field && shouldApplyAutofillValue({
        candidate: value,
        currentValue: field.value,
        dirty: field.dataset.autofillDirty === 'true',
        autoFilled: field.dataset.autofillApplied === 'true'
    });

    const preencherDados = jogador => {
        const valores = getPlayerAutofillValues(jogador);
        if (!valores) return;
        ['nome_guerra', 'posicao', 'nacionalidade', 'nascimento'].forEach(key => {
            const field = fields[key];
            if (!canFill(field, valores[key])) return;
            field.value = valores[key];
            field.dataset.autofillApplied = 'true';
        });

        const elFoto = fields.foto;
        const fotoArea = document.getElementById('paste-area-jogador');
        const foto = valores.foto;
        if (canFill(elFoto, foto)) {
            elFoto.value = foto;
            elFoto.dataset.autofillApplied = 'true';
            if (fotoArea) fotoArea.innerHTML = `<img src="${foto}" style="max-height:80px;">`;
        }
    };

    // A foto fica fora da carga principal: é buscada sob demanda e pode estar
    // salva apenas no cadastro de outra temporada do mesmo jogador.
    const buscarFoto = async (jogador, requestVersion, nomeNormalizado) => {
        const buscaAtual = () => requestVersion === lookupVersion
            && normalizePlayerLookupName(nameInp.value) === nomeNormalizado
            && canFill(fields.foto, 'foto');
        for (const candidato of getPlayerPhotoCandidates(jogador, state.jogadores)) {
            if (!buscaAtual()) return;
            try {
                const foto = await requestMedia('jogadores', candidato.id);
                if (!isUsablePlayerPhoto(foto)) continue;
                if (buscaAtual()) preencherDados({ foto });
                return;
            } catch (error) {
                console.warn('Não foi possível carregar a foto do jogador encontrado.', error);
            }
        }
    };

    // Ao trocar o nome, a foto preenchida para o jogador anterior não pode
    // permanecer no formulário e ser salva no jogador errado.
    const limparFotoAutomatica = () => {
        const elFoto = fields.foto;
        if (!elFoto || elFoto.dataset.autofillApplied !== 'true' || elFoto.dataset.autofillDirty === 'true') return;
        elFoto.value = '';
        delete elFoto.dataset.autofillApplied;
        const fotoArea = document.getElementById('paste-area-jogador');
        if (fotoArea) fotoArea.textContent = 'Ctrl+V';
    };

    const localizarJogador = async (nomeDigitado, nomeNormalizado) => {
        // A lista local já contém os cadastros e evita uma viagem ao banco
        // para o caso comum. A foto não participa desta busca rápida.
        let dados = state.jogadores.filter(player =>
            normalizePlayerLookupName(player.nome_completo) === nomeNormalizado
        );
        if (dados.length === 0 && supabaseClient) {
            const exact = await supabaseClient
                .from('jogadores')
                .select('id, nome_completo, nome_guerra, posicao, nacionalidade, nascimento, temporada')
                .ilike('nome_completo', nomeDigitado)
                .order('temporada', { ascending: false })
                .limit(10);
            if (!exact.error) dados = exact.data || [];
        }
        return selectMostRecentPlayer(dados.filter(player =>
            normalizePlayerLookupName(player.nome_completo) === nomeNormalizado
        ));
    };

    let cachedLookup = { nome: '', promise: null, jogador: null };
    const iniciarBusca = (nomeDigitado, nomeNormalizado) => {
        if (cachedLookup.nome === nomeNormalizado && cachedLookup.promise) return cachedLookup.promise;
        nameInp.setAttribute('aria-busy', 'true');
        const promise = localizarJogador(nomeDigitado, nomeNormalizado);
        cachedLookup = { nome: nomeNormalizado, promise, jogador: null };
        promise.then(jogador => {
            if (cachedLookup.nome === nomeNormalizado && cachedLookup.promise === promise) {
                cachedLookup.jogador = jogador;
            }
            return jogador;
        }).catch(error => {
            console.warn('Não foi possível buscar os dados do jogador para preenchimento automático.', error);
        }).finally(() => {
            if (cachedLookup.nome === nomeNormalizado && cachedLookup.promise === promise) {
                nameInp.removeAttribute('aria-busy');
            }
        });
        return promise;
    };

    const prepararBusca = () => {
        lookupVersion += 1;
        focoDirecionado = false;
        clearTimeout(lookupTimer);
        const nomeDigitado = nameInp.value.trim();
        const nomeNormalizado = normalizePlayerLookupName(nomeDigitado);
        cachedLookup = { nome: nomeNormalizado, promise: null, jogador: null };
        limparFotoAutomatica();
        if (nomeNormalizado.length < 3) {
            nameInp.removeAttribute('aria-busy');
            return;
        }
        const requestVersion = lookupVersion;
        lookupTimer = setTimeout(() => {
            if (requestVersion === lookupVersion && normalizePlayerLookupName(nameInp.value) === nomeNormalizado) {
                void iniciarBusca(nomeDigitado, nomeNormalizado);
            }
        }, 180);
    };
    nameInp.addEventListener('input', prepararBusca);

    // Preenche apenas na entrada do campo seguinte. Assim a consulta já pode
    // estar em cache, mas nunca muda o formulário enquanto o nome é digitado.
    fields.nome_guerra?.addEventListener('focus', async () => {
        clearTimeout(lookupTimer);
        const requestVersion = lookupVersion;
        const nomeDigitado = nameInp.value.trim();
        const nomeNormalizado = normalizePlayerLookupName(nomeDigitado);
        if (nomeNormalizado.length < 3) return;
        try {
            const jogador = cachedLookup.nome === nomeNormalizado && cachedLookup.jogador
                ? cachedLookup.jogador
                : await iniciarBusca(nomeDigitado, nomeNormalizado);
            if (requestVersion !== lookupVersion || normalizePlayerLookupName(nameInp.value) !== nomeNormalizado || !jogador) return;
            preencherDados(jogador);
            showToast(`Dados encontrados para ${jogador.nome_completo} — preenchidos automaticamente.`, 'success');
            // Espera a foto antes de liberar o Enter, para não salvar sem ela.
            if (!isUsablePlayerPhoto(fields.foto?.value)) await buscarFoto(jogador, requestVersion, nomeNormalizado);
            // Só direciona uma vez por nome e nunca na edição: assim ainda é
            // possível voltar ao campo para corrigir o nome de guerra.
            if (requestVersion !== lookupVersion || state.editingId || focoDirecionado
                || fields.nome_guerra.dataset.autofillDirty === 'true') return;
            focoDirecionado = true;
            focusSaveButtonFrom(fields.nome_guerra);
        } catch (error) {
            console.warn('Não foi possível buscar os dados do jogador para preenchimento automático.', error);
        }
    });
};

// INITIAL LISTENERS
tabButtons.forEach(btn => btn.addEventListener('click', () => { 
    // Only handle if it's a Cadastros tab
    if (!btn.closest('#cadastros-section')) return;
    
    tabButtons.forEach(b => b.classList.remove('active')); 
    btn.classList.add('active'); 
    renderTab(btn.dataset.tab); 
}));
document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => {
    const page = item.dataset.page;
    if (['estadios', 'competicoes', 'arbitros', 'jogadores', 'cadastros'].includes(page)) {
        if (!requireAdmin('A página Cadastros é restrita ao administrador.')) return;
        showSection('cadastros');
        const targetTab = page === 'cadastros' ? 'adversarios' : page;
        renderTab(targetTab);
        const tabBtn = document.querySelector(`.tab-btn[data-tab="${targetTab}"]`);
        if (tabBtn) {
            tabButtons.forEach(b => b.classList.remove('active'));
            tabBtn.classList.add('active');
        }
    } else if (page === 'elenco') {
        showSection('elenco');
        renderElenco();
    } else if (page === 'artilheiros') {
        showSection('artilheiros');
        renderCurrentArtTab();
    } else if (page === 'cartoes') {

        showSection('cartoes');
        renderCartoes();
    } else if (page === 'arbitragem') {
        showSection('arbitragem');
        renderArbitragem();
    } else if (page === 'estatisticas') {
        showSection('estatisticas');
        renderEstatisticas();
    } else if (page === 'publico-renda') {
        showSection('publico-renda');
        populatePRFilters();
        renderPublicoRenda();
    } else {
        showSection(page);
    }
}));
document.getElementById('btn-novo-jogo')?.addEventListener('click', () => {
    if (!requireAdmin('Apenas o administrador pode cadastrar jogos.')) return;
    renderNovoJogoPage();
});
['filter-temporada', 'filter-campeonato', 'filter-rodada', 'filter-casa', 'filter-fora', 'filter-estadio', 'filter-arbitro', 'filter-publico-min', 'filter-publico-max'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => scheduleInputRender('jogos', renderJogos));
});
['elenco-filter-temporada', 'elenco-filter-posicao', 'elenco-filter-status', 'elenco-filter-nome', 'elenco-filter-nacionalidade'].forEach(id => document.getElementById(id)?.addEventListener('change', renderElenco));
['elenco-filter-idade-min', 'elenco-filter-idade-max'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => scheduleInputRender('elenco', renderElenco));
});
['art-filter-temporada', 'art-filter-jogador', 'art-filter-posicao', 'art-filter-adversario', 'art-filter-estadio', 'art-filter-campeonato', 'art-filter-tipo', 'art-filter-nacionalidade'].forEach(id => document.getElementById(id)?.addEventListener('change', renderCurrentArtTab));
['cart-filter-temporada', 'cart-filter-time', 'cart-filter-posicao'].forEach(id => document.getElementById(id)?.addEventListener('change', renderCartoes));
['stc-filter-temporada', 'stc-filter-tecnico', 'stc-filter-tipo'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
        if (state.isUpdating) return;
        renderEstatisticas();
    });
});
['stt-filter-temporada'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
        if (state.isUpdating) return;
        renderEstatisticas();
    });
});
document.getElementById('stt-filter-tecnico')?.addEventListener('input', debounce(() => {
    if (state.isUpdating) return;
    renderEstatisticas();
}, 300));

['sti-filter-temporada', 'sti-filter-jogador', 'sti-filter-posicao'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
        if (state.isUpdating) return;
        renderEstatisticas();
    });
});

document.getElementById('export-csv')?.addEventListener('click', () => { let csv = 'Data,Campeonato,Rodada/Fase,Casa,Placar,Fora,Árbitro,Público,Renda\n'; state.jogos.forEach(j => { csv += `${j.data},${j.campeonato},"${String(j.rodada || '').replace(/"/g, '""')}",${j.casa},${j.golsCasa}x${j.golsFora},${j.fora},${j.arbitro},${j.publico},${j.renda}\n`; }); const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }); const url = window.URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'jogos.csv'; a.click(); });
document.getElementById('export-artilheiros-csv')?.addEventListener('click', () => {
    // Basic export for artilheiros
    alert('Artilheiros exportados com sucesso! (Funcionalidade demonstrativa)');
});


// JOGADORES STATISTICS PAGE
const renderJogadoresPage = () => {
    const container = document.getElementById('jogadores-grid-container');
    if (!container) return;

    const deInp = document.getElementById('jogadores-filter-temp-de');
    const ateInp = document.getElementById('jogadores-filter-temp-ate');
    const nomeInp = document.getElementById('jogadores-filter-nome');

    if (deInp && !deInp.dataset.bound) {
        const schedulePlayersRender = () => scheduleInputRender('jogadores-page', renderJogadoresPage);
        deInp.addEventListener('input', () => { state.jogadoresFilterDe = deInp.value; state.jogadoresCurrentPage = 1; schedulePlayersRender(); });
        ateInp.addEventListener('input', () => { state.jogadoresFilterAte = ateInp.value; state.jogadoresCurrentPage = 1; schedulePlayersRender(); });
        nomeInp.addEventListener('input', () => { state.jogadoresFilterNome = nomeInp.value; state.jogadoresCurrentPage = 1; schedulePlayersRender(); });
        deInp.dataset.bound = 'true';
    }

    // Listeners para as abas de posição
    const posTabs = document.querySelectorAll('#jogadores-pos-tabs .tab-btn');
    posTabs.forEach(btn => {
        if (!btn.dataset.bound) {
            btn.addEventListener('click', () => {
                posTabs.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                state.jogadoresCurrentPos = btn.dataset.pos;
                state.jogadoresCurrentPage = 1;
                renderJogadoresPage();
            });
            btn.dataset.bound = 'true';
        }
    });

    // Agregação de dados com filtros de temporada
    const statsMap = {};
    const fDe = parseInt(state.jogadoresFilterDe) || 0;
    const fAte = parseInt(state.jogadoresFilterAte) || 9999;

    state.jogos.forEach(j => {
        const temp = parseInt(j.temporada);
        if (temp < fDe || temp > fAte) return;

        const isMandante = (j.casa || '').toLowerCase().includes('atlético');
        const golsAdv = parseInt(isMandante ? j.golsFora : j.golsCasa) || 0;

        if (Array.isArray(j.lineupGalo)) {
            j.lineupGalo.forEach(l => {
                const idJogador = getGamePlayerGlobalId(l);
                if (!idJogador) return;
                
                if (!statsMap[idJogador]) {
                    const pInfo = getPlayerByGlobalId(idJogador, j.temporada);
                    statsMap[idJogador] = {
                        idJogador,
                        nome: pInfo?.nome_guerra || l.jogador || 'Jogador',
                        foto: pInfo?.foto || l.foto || DEFAULT_PLAYER_PHOTO,
                        posicao: pInfo?.posicao || l.posicao || '-',
                        jogos: 0,
                        v: 0, e: 0, d: 0,
                        gols: 0,
                        gs: 0, // Gols Sofridos
                        cs: 0
                    };
                }
                
                const s = statsMap[idJogador];
                s.jogos++;
                const golsGalo = parseInt(isMandante ? j.golsCasa : j.golsFora) || 0;
                if (golsGalo > golsAdv) s.v++;
                else if (golsGalo === golsAdv) s.e++;
                else s.d++;

                s.gols += parseInt(l.golsCount) || 0;
                
                // Se for goleiro, computa gols sofridos
                if (s.posicao === 'Goleiro') {
                    s.gs += golsAdv;
                }

                if (golsAdv === 0) s.cs++;
            });
        }
    });

    let list = Object.values(statsMap);

    // Filtro por Nome
    if (state.jogadoresFilterNome) {
        const term = normalizeString(state.jogadoresFilterNome);
        list = list.filter(p => normalizeString(p.nome).includes(term));
    }

    // Filtro por posição
    if (state.jogadoresCurrentPos !== 'Geral') {
        const pos = state.jogadoresCurrentPos;
        list = list.filter(p => {
            if (pos === 'Goleiro') return p.posicao === 'Goleiro';
            if (pos === 'Lateral-Direito') return p.posicao === 'Lateral-Direito';
            if (pos === 'Lateral-Esquerdo') return p.posicao === 'Lateral-Esquerdo';
            if (pos === 'Zagueiro') return p.posicao === 'Zagueiro';
            if (pos === 'Volante') return p.posicao === 'Volante';
            if (pos === 'Meia') return p.posicao === 'Meia';
            if (pos === 'Atacante') return p.posicao === 'Atacante';
            if (pos === 'Técnico') return p.posicao === 'Técnico';
            return true;
        });
    }

    // Ordenação (por jogos desc)
    list.sort((a, b) => b.jogos - a.jogos || b.gols - a.gols);

    // Paginação
    const rowsPerPage = 20; 
    const totalPages = Math.ceil(list.length / rowsPerPage);
    if (state.jogadoresCurrentPage > totalPages) state.jogadoresCurrentPage = 1;
    const page = state.jogadoresCurrentPage;
    const paginated = list.slice((page - 1) * rowsPerPage, page * rowsPerPage);

    // Renderização em Cards
    container.innerHTML = paginated.length === 0 ? '<div style="grid-column:1/-1; text-align:center; padding:3rem; color:var(--text-muted);">Nenhum jogador encontrado para estes filtros.</div>' : 
        paginated.map((p, i) => {
            const rank = ((page - 1) * rowsPerPage) + i + 1;
            const isGoleiro = p.posicao === 'Goleiro';
            
            return `
                <div class="player-card" onclick="renderPlayerCareerDetail('${p.idJogador}')" style="cursor:pointer;">
                    <div class="player-rank">#${rank}</div>
                    <img src="${p.foto}" class="player-photo" onerror="this.src='${DEFAULT_PLAYER_PHOTO}'">
                    <div class="player-info">
                        <h3 class="player-name">${p.nome}</h3>
                        <div class="player-pos-badge">${p.posicao}</div>
                        <div class="player-stats-summary" style="grid-template-columns: ${isGoleiro ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)'};">
                            <div class="stat-item">
                                <span class="stat-value">${p.jogos}</span>
                                <span class="stat-label">Jogos</span>
                            </div>
                            ${isGoleiro ? `
                                <div class="stat-item">
                                    <span class="stat-value" style="color:var(--danger-color);">${p.gs}</span>
                                    <span class="stat-label">GS</span>
                                </div>
                                <div class="stat-item">
                                    <span class="stat-value" style="color:var(--success-color);">${p.gols}</span>
                                    <span class="stat-label">Gols</span>
                                </div>
                            ` : `
                                <div class="stat-item">
                                    <span class="stat-value" style="color:var(--success-color);">${p.gols}</span>
                                    <span class="stat-label">Gols</span>
                                </div>
                            `}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

    // Atualizar Paginação
    const paginDiv = document.getElementById('jogadores-pagination');
    if (paginDiv) {
        if (totalPages > 1) {
            paginDiv.style.display = 'flex';
            paginDiv.innerHTML = `
                <button class="page-btn" onclick="state.jogadoresCurrentPage=${page - 1}; renderJogadoresPage();" ${page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
                <span style="font-weight:600;">Página ${page} de ${totalPages} <span style="font-size:0.8rem; color:var(--text-muted);">(${list.length} jogadores)</span></span>
                <button class="page-btn" onclick="state.jogadoresCurrentPage=${page + 1}; renderJogadoresPage();" ${page >= totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
            `;
        } else {
            paginDiv.style.display = 'none';
        }
    }
};

const renderPlayerCareerDetail = (idJogador) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.display = 'flex';
    overlay.style.zIndex = '5000';
    
    const pInfo = getPlayerByGlobalId(idJogador);
    const isGoleiro = pInfo?.posicao === 'Goleiro';
    
    // Coleta de jogos para estreia e último jogo
    let playerGames = [];
    
    // Agregação por temporada
    const seasonsMap = {};
    state.jogos.forEach(j => {
        const line = j.lineupGalo?.find(l => getGamePlayerGlobalId(l) === String(idJogador));
        if (!line) return;
        
        playerGames.push(j);
        
        const temp = j.temporada;
        if (!seasonsMap[temp]) seasonsMap[temp] = { temporada: temp, j: 0, v: 0, e: 0, d: 0, gols: 0, cs: 0, gs: 0, jssg: 0, jsmg: 0 };
        
        const isMandante = (j.casa || '').toLowerCase().includes('atlético');
        const golsGalo = parseInt(isMandante ? j.golsCasa : j.golsFora) || 0;
        const golsAdv = parseInt(isMandante ? j.golsFora : j.golsCasa) || 0;
        
        const s = seasonsMap[temp];
        s.j++;
        if (golsGalo > golsAdv) s.v++;
        else if (golsGalo === golsAdv) s.e++;
        else s.d++;
        
        const gCount = parseInt(line.golsCount) || 0;
        s.gols += gCount;
        
        if (isGoleiro) {
            s.gs += golsAdv;
            if (golsAdv === 0) s.jssg++;
        }
        if (gCount === 0) s.jsmg++;
        
        if (golsAdv === 0) s.cs++;
    });

    // Ordenação cronológica para Estreia e Último Jogo
    playerGames.sort((a, b) => new Date(a.data) - new Date(b.data));

    const formatFullMatchInfo = (j) => {
        if (!j) return 'N/I';
        const dateStr = j.data.split('-').reverse().join('/');
        return `${dateStr} - ${j.casa} ${j.golsCasa}x${j.golsFora} ${j.fora} - ${j.campeonato}`;
    };

    const debutInfo = formatFullMatchInfo(playerGames[0]);
    const lastInfo = formatFullMatchInfo(playerGames[playerGames.length - 1]);
    
    // Find first goal
    const gamesWithGoals = playerGames.filter(j => {
        const line = j.lineupGalo?.find(l => getGamePlayerGlobalId(l) === String(idJogador));
        return line && parseInt(line.golsCount) > 0;
    });
    // playerGames is already sorted chronologically, so index 0 is the first goal
    const firstGoalInfo = gamesWithGoals.length > 0 ? formatFullMatchInfo(gamesWithGoals[0]) : null;

    // Sorting seasons oldest to newest (ascending)
    const seasons = Object.values(seasonsMap).sort((a, b) => a.temporada - b.temporada);
    
    // Calculate Totals
    const totals = seasons.reduce((acc, s) => {
        acc.j += s.j;
        acc.v += s.v;
        acc.e += s.e;
        acc.d += s.d;
        acc.gols += s.gols;
        acc.gs += s.gs || 0;
        acc.jssg += s.jssg || 0;
        acc.jsmg += s.jsmg || 0;
        return acc;
    }, { j: 0, v: 0, e: 0, d: 0, gols: 0, gs: 0, jssg: 0, jsmg: 0 });
    const foto = pInfo?.foto || DEFAULT_PLAYER_PHOTO;

    overlay.innerHTML = `
        <div class="modal-content" style="padding: 2rem; width: 95%; max-width: 900px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 1.5rem;">
                <div style="display:flex; align-items:center; gap:1.5rem;">
                    <img src="${foto}" style="width:80px; height:80px; border-radius:50%; object-fit:cover; border:3px solid var(--primary-color);">
                    <div>
                        <h2 style="margin:0; font-size:1.8rem;">${pInfo?.nome_guerra || 'Jogador'}</h2>
                        <div style="color:var(--text-muted); font-size:0.9rem;">${pInfo?.nome_completo || ''}</div>
                        <div class="badge position-badge" style="margin-top:0.5rem;">${pInfo?.posicao || '-'}</div>
                    </div>
                </div>
                <button class="btn-icon" onclick="this.closest('.modal-overlay').remove()"><i class="fas fa-times" style="font-size:1.5rem;"></i></button>
            </div>

            <div style="margin-bottom: 1.5rem; padding: 1rem; background: var(--bg-highlight); border-radius: 8px; border-left: 4px solid var(--primary-color);">
                <div style="margin-bottom: 0.5rem; font-size: 0.95rem;">
                    <strong style="color: var(--text-muted);">Estreia:</strong> 
                    <span style="margin-left: 0.5rem; font-weight: 500;">${debutInfo}</span>
                </div>
                <div style="margin-bottom: ${firstGoalInfo ? '0.5rem' : '0'}; font-size: 0.95rem;">
                    <strong style="color: var(--text-muted);">Último Jogo:</strong> 
                    <span style="margin-left: 0.5rem; font-weight: 500;">${lastInfo}</span>
                </div>
                ${firstGoalInfo ? `
                <div style="font-size: 0.95rem;">
                    <strong style="color: var(--text-muted);">Primeiro gol:</strong> 
                    <span style="margin-left: 0.5rem; font-weight: 500;">${firstGoalInfo}</span>
                </div>
                ` : ''}
            </div>

            <div class="stats-section">
                <div class="stats-section-title">Histórico por Temporada</div>
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Temporada</th>
                            <th>Jogos</th>
                            <th style="color:var(--success-color);">V</th>
                            <th style="color:var(--warning-color);">E</th>
                            <th style="color:var(--danger-color);">D</th>
                            <th>Gols</th>
                            ${isGoleiro ? `
                                <th style="color:var(--danger-color);" title="Gols Sofridos">GS</th>
                                <th title="Jogos Sem Sofrer Gol">JSSG</th>
                            ` : `
                                <th title="Jogos Sem Marcar Gol">JSMG</th>
                            `}
                            <th>Aprov</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${seasons.map(s => {
                            const aprov = s.j > 0 ? (((s.v * 3) + s.e) / (s.j * 3) * 100).toFixed(1) : 0;
                            return `
                                <tr>
                                    <td style="font-weight:bold; color:var(--primary-color);">${s.temporada}</td>
                                    <td>${s.j}</td>
                                    <td style="color:var(--success-color);">${s.v}</td>
                                    <td>${s.e}</td>
                                    <td style="color:var(--danger-color);">${s.d}</td>
                                    <td style="font-weight:bold;">${s.gols}</td>
                                    ${isGoleiro ? `
                                        <td style="color:var(--danger-color);">${s.gs}</td>
                                        <td style="color:#27ae60;">${s.jssg}</td>
                                    ` : `
                                        <td style="color:var(--text-muted);">${s.jsmg}</td>
                                    `}
                                    <td style="font-weight:600;">${aprov}%</td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                    <tfoot>
                        <tr style="background: rgba(255, 255, 255, 0.05); font-weight: bold; border-top: 2px solid rgba(255, 255, 255, 0.1);">
                            <td style="color: var(--text-main);">TOTAL</td>
                            <td>${totals.j}</td>
                            <td style="color:var(--success-color);">${totals.v}</td>
                            <td>${totals.e}</td>
                            <td style="color:var(--danger-color);">${totals.d}</td>
                            <td>${totals.gols}</td>
                            ${isGoleiro ? `
                                <td style="color:var(--danger-color);">${totals.gs}</td>
                                <td style="color:#27ae60;">${totals.jssg}</td>
                            ` : `
                                <td style="color:var(--text-muted);">${totals.jsmg}</td>
                            `}
                            <td>${totals.j > 0 ? (((totals.v * 3) + totals.e) / (totals.j * 3) * 100).toFixed(1) : 0}%</td>
                        </tr>
                    </tfoot>

                </table>
                <div style="margin-top: 1rem; font-size: 0.8rem; color: var(--text-muted); display: flex; gap: 1.5rem;">
                    ${isGoleiro ? `
                        <span><strong>GS:</strong> Gols Sofridos</span>
                        <span><strong>JSSG:</strong> Jogos Sem Sofrer Gol</span>
                    ` : `
                        <span><strong>JSMG:</strong> Jogos Sem Marcar Gol</span>
                    `}
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
};

// DASHBOARD & DATA MGMT
const renderDashboard = () => {
    window.populateDashboardFilters();

    const isCurrentYearOnly = document.getElementById('dash-filtro-ano')?.checked;
    const somenteOficiais = document.getElementById('dash-filtro-oficiais')?.checked;
    const deYear = document.getElementById('dash-filter-temp-de')?.value;
    const ateYear = document.getElementById('dash-filter-temp-ate')?.value;
    let rawTop = parseInt(document.getElementById('dash-top-limit')?.value);
    if (isNaN(rawTop)) rawTop = 10;
    const topLimit = Math.min(150, Math.max(1, rawTop));
    const apenasEstrangeiros = document.getElementById('dash-filtro-estrangeiros')?.checked;

    const titArt = document.getElementById('dash-rank-art-title');
    if (titArt) titArt.innerText = `Top ${topLimit} Artilheiros`;

    const titAma = document.getElementById('dash-rank-ama-title');
    if (titAma) titAma.innerText = `Top ${topLimit} Cartões Amarelos`;

    const titVer = document.getElementById('dash-rank-ver-title');
    if (titVer) titVer.innerText = `Top ${topLimit} Cartões Vermelhos`;
    
    let jogos = state.jogos || [];
    
    if (isCurrentYearOnly) {
        const currentYear = new Date().getFullYear().toString();
        jogos = jogos.filter(j => j.temporada === currentYear || j.data?.includes(currentYear));
    } else if (deYear && ateYear) {
        const yStart = parseInt(deYear);
        const yEnd = parseInt(ateYear);
        jogos = jogos.filter(j => {
            const y = parseInt(j.temporada || j.data?.substring(0, 4));
            return y >= yStart && y <= yEnd;
        });
    }

    if (somenteOficiais) {
        jogos = jogos.filter(j => {
            const campLower = (j.campeonato || '').toLowerCase();
            return !campLower.includes('amistoso');
        });
    }
    
    let jogosTotal = jogos.length;
    let v = 0, e = 0, d = 0;
    let publicoTotal = 0, jogosComPublico = 0;
    let rendaTotal = 0, jogosComRenda = 0;
    let gm = 0, gs = 0;
    let cs = 0, cg = 0;
    
    const rankHelpers = {
        getGlobalId: getGamePlayerGlobalId,
        resolveById: getPlayerByGlobalId,
        resolveByReference: getPlayerFromGameReference,
        normalizeName: normalizeString
    };
    const {
        artilheirosMap,
        amarelosMap,
        vermelhosMap
    } = typeof buildDashboardPlayerRankMaps === 'function'
        ? buildDashboardPlayerRankMaps(jogos, rankHelpers)
        : { artilheirosMap: {}, amarelosMap: {}, vermelhosMap: {} };

    jogos.forEach(j => {
        // V, E, D
        const isMandante = j.casa === 'Atlético-MG' || j.casa === 'Atlético';
        const golsA = parseInt(j.golsCasa) || 0;
        const golsB = parseInt(j.golsFora) || 0;
        
        let golsGalo = isMandante ? golsA : golsB;
        let golsAdv = isMandante ? golsB : golsA;
        
        gm += golsGalo;
        gs += golsAdv;
        
        if(golsGalo > golsAdv) v++;
        else if(golsGalo === golsAdv) e++;
        else d++;
        
        if (golsAdv === 0) cs++;
        if (golsGalo === 0) cg++;
        
        // Público e Renda (Apenas Mandante)
        const casaLower = (j.casa || '').toLowerCase();
        // Critério estrito para evitar pegar "Athletico-PR" ou similares
        const isMandanteReal = casaLower === 'atlético' || casaLower === 'atletico' || casaLower === 'atlético-mg';

        if (isMandanteReal) {
            if (j.publico && j.publico !== 'N/I') {
                let p = typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, '')) || 0;
                if (p > 0) { publicoTotal += p; jogosComPublico++; }
            }
            if (j.renda && j.renda !== 'N/I') {
                let rValue = 0;
                if (typeof j.renda === 'number') {
                    rValue = j.renda;
                } else {
                    // Trata formatos: "R$ 1.234,56", "1234,56", "1.234,56"
                    let cleanR = String(j.renda).replace('R$', '').trim();
                    if (cleanR.includes(',') && cleanR.includes('.')) {
                        cleanR = cleanR.replace(/\./g, '').replace(',', '.');
                    } else if (cleanR.includes(',')) {
                        cleanR = cleanR.replace(',', '.');
                    }
                    rValue = parseFloat(cleanR) || 0;
                }
                if (rValue > 0) { rendaTotal += rValue; jogosComRenda++; }
            }
        }
    });

    // Top Cards
    let aproveitamento = jogosTotal > 0 ? (((v * 3) + (e * 1)) / (jogosTotal * 3)) * 100 : 0;
    let mediaP = jogosComPublico > 0 ? Math.round(publicoTotal / jogosComPublico) : 0;
    let mediaR = jogosComRenda > 0 ? rendaTotal / jogosComRenda : 0;
    
    document.getElementById('dash-jogos-total').innerText = jogosTotal.toLocaleString('pt-BR');
    document.getElementById('dash-aproveitamento').innerText = aproveitamento.toFixed(1) + '%';
    document.getElementById('dash-media-publico').innerText = mediaP.toLocaleString('pt-BR');
    document.getElementById('dash-media-renda').innerText = mediaR.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
    
    // Mid Cards
    document.getElementById('dash-vitorias').innerText = v.toLocaleString('pt-BR');
    document.getElementById('dash-empates').innerText = e.toLocaleString('pt-BR');
    document.getElementById('dash-derrotas').innerText = d.toLocaleString('pt-BR');
    document.getElementById('dash-cs').innerText = cs.toLocaleString('pt-BR');
    document.getElementById('dash-cg').innerText = cg.toLocaleString('pt-BR');
    
    document.getElementById('dash-gm').innerText = gm.toLocaleString('pt-BR');
    document.getElementById('dash-gs').innerText = gs.toLocaleString('pt-BR');
    document.getElementById('dash-mgm').innerText = jogosTotal > 0 ? (gm / jogosTotal).toFixed(2) : '0.00';
    document.getElementById('dash-mgs').innerText = jogosTotal > 0 ? (gs / jogosTotal).toFixed(2) : '0.00';
    
    const totaisAmarelos = Object.values(amarelosMap).reduce((a, b) => a + b.count, 0);
    const totaisVermelhos = Object.values(vermelhosMap).reduce((a, b) => a + b.count, 0);
    document.getElementById('dash-ca').innerText = totaisAmarelos.toLocaleString('pt-BR');
    document.getElementById('dash-cv').innerText = totaisVermelhos.toLocaleString('pt-BR');

    // Helper for Rankings
    const renderRank = (mapHash, containerId, colorCount) => {
        let sorted = Object.values(mapHash).sort((a, b) =>
            b.count - a.count || String(a.nome).localeCompare(String(b.nome))
        );
        
        if (apenasEstrangeiros) {
            const normalize = (str) => (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
            sorted = sorted.filter(item => {
                const registros = item.idJogador
                    ? state.jogadores.filter(p => String(p.id_jogador) === String(item.idJogador))
                    : state.jogadores.filter(p =>
                        normalize(p.nome_guerra) === normalize(item.nome)
                        || normalize(p.nome_completo) === normalize(item.nome)
                    );
                // Se não encontrado no cadastro, inclui (não sabemos a nacionalidade)
                if (registros.length === 0) return true;
                // Inclui se QUALQUER registro indicar nacionalidade estrangeira (não-Brasil e não vazia)
                const temEstrangeiro = registros.some(p => {
                    const nac = normalize(p.nacionalidade || '');
                    return nac !== '' && nac !== 'brasil';
                });
                if (temEstrangeiro) return true;
                // Verifica se algum registro tem nacionalidade definida
                const temNacionalidade = registros.some(p => (p.nacionalidade || '').trim() !== '');
                // Se nenhum registro tem nacionalidade definida, inclui (incerto)
                return !temNacionalidade;
            });
        }
        
        sorted = sorted.slice(0, topLimit);

        const container = document.getElementById(containerId);
        if(!container) return;
        
        if(sorted.length === 0) {
            container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.85rem;">Nenhum registro.</span>';
            return;
        }
        
        let htmlBuffer = '';
        sorted.forEach((item, index) => {
            const player = item.player || (item.idJogador ? getPlayerByGlobalId(item.idJogador) : null)
                || state.jogadores.find(p => p.nome_guerra === item.nome);
            const rawFoto = player?.foto || '';
            const photoSrc = isCadastroMediaUsable(rawFoto) ? rawFoto : CADASTRO_AVATAR_PLACEHOLDER;
            const photo = player
                ? `<img src="${photoSrc}"${player.id != null ? ` data-media-table="jogadores" data-media-id="${player.id}"` : ''} style="width: 30px; height: 30px; border-radius: 50%; object-fit: cover;" onerror="this.src='${CADASTRO_AVATAR_PLACEHOLDER}'">`
                : `<div style="width:30px;height:30px;border-radius:50%;background:#eee;display:flex;align-items:center;justify-content:center;font-size:0.7rem;"><i class="fas fa-user"></i></div>`;
            htmlBuffer += `
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.9rem;">
                    <div style="display: flex; align-items: center; gap: 0.8rem;">
                        <span style="color: #bdc3c7; font-weight: bold; width: 20px;">#${index+1}</span>
                        ${photo}
                        <span style="font-weight: 500; color: var(--text-main);">${item.nome}</span>
                    </div>
                    <span style="font-weight: bold; font-size: 1.1rem; color: ${colorCount};">${item.count.toLocaleString('pt-BR')}</span>
                </div>
            `;
        });
        container.innerHTML = htmlBuffer;
    };

    renderRank(artilheirosMap, 'dash-rank-artilheiros', 'var(--text-main)');
    renderRank(amarelosMap, 'dash-rank-amarelos', '#f39c12');
    renderRank(vermelhosMap, 'dash-rank-vermelhos', '#c0392b');
};

// PUBLICO E RENDA LOGIC
const populatePRFilters = () => {
    setupAutocomplete('pr-filter-temporada', 'jogos', 'temporada', null, null, false);
    setupAutocomplete('pr-filter-campeonato', 'jogos', 'campeonato', null, null, false);
    setupAutocomplete('pr-filter-adversario', 'adversarios', 'clube', null, null, false);
    setupAutocomplete('pr-filter-estadio', 'estadios', 'nome', null, null, false);
    
    ['pr-filter-temporada', 'pr-filter-campeonato', 'pr-filter-adversario', 'pr-filter-estadio'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.dataset.filterBound) {
            el.addEventListener('input', () => {
                state.currentPage = 1;
                scheduleInputRender('publico-renda', () => {
                    const activeTab = document.querySelector('#pr-tabs-header .tab-btn.active')?.dataset.tab || 'hist-temporada';
                    renderPublicoRenda(activeTab);
                    updatePRFiltersOptions(id); // Atualiza os outros filtros
                });
            });
            el.dataset.filterBound = 'true';
        }
    });

    // Inicializa as opções se ainda não foram carregadas
    updatePRFiltersOptions();
};

const updatePRFiltersOptions = (excludeId = null) => {
    const fTemp = document.getElementById('pr-filter-temporada')?.value.toLowerCase();
    const fComp = document.getElementById('pr-filter-campeonato')?.value.toLowerCase();
    const fAdv = document.getElementById('pr-filter-adversario')?.value.toLowerCase();
    const fEst = document.getElementById('pr-filter-estadio')?.value.toLowerCase();

    // Filtra os jogos baseando-se no que Já está selecionado PARA populat os filtros
    let filtered = (state.jogos || []).filter(j => j.casa === 'Atlético' || j.casa === 'Atlético-MG');

    // Funções auxiliares para popular cada campo
    const populatePRAutocomplete = (id, field, sourceData) => {
        if (id === excludeId) return; // Não filtra o campo que o usuário está digitando no momento
        
        // Aplica os filtros dos OUTROS campos para ver o que sobra neste
        let currentFiltered = filtered;
        if (id !== 'pr-filter-temporada' && fTemp) currentFiltered = currentFiltered.filter(j => j.temporada.toLowerCase().includes(fTemp));
        if (id !== 'pr-filter-campeonato' && fComp) currentFiltered = currentFiltered.filter(j => j.campeonato.toLowerCase().includes(fComp));
        if (id !== 'pr-filter-adversario' && fAdv) currentFiltered = currentFiltered.filter(j => j.fora.toLowerCase().includes(fAdv));
        if (id !== 'pr-filter-estadio' && fEst) currentFiltered = currentFiltered.filter(j => (j.estadio || '').toLowerCase().includes(fEst));

        const uniqueValues = [...new Set(currentFiltered.map(j => j[field]))].filter(Boolean).sort();
        
        // Reconfigura o autocomplete com os novos valores
        const sourceName = `dynamic_${id}`;
        state[sourceName] = uniqueValues.map(v => ({ [field]: v }));
        setupAutocomplete(id, sourceName, field, null, null, false); // false para não mostrar "Novo" nestes filtros
    };

    populatePRAutocomplete('pr-filter-temporada', 'temporada');
    populatePRAutocomplete('pr-filter-campeonato', 'campeonato');
    populatePRAutocomplete('pr-filter-adversario', 'fora');
    populatePRAutocomplete('pr-filter-estadio', 'estadio');
};

const clearPRFilters = () => {
    ['pr-filter-temporada', 'pr-filter-campeonato', 'pr-filter-adversario', 'pr-filter-estadio'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    state.currentPage = 1;
    const activeTab = document.querySelector('#pr-tabs-header .tab-btn.active')?.dataset.tab || 'hist-temporada';
    renderPublicoRenda(activeTab);
};

const renderPublicoRenda = (tabId = 'hist-temporada') => {
    // Tab switching internal
    const prTabsHeader = document.getElementById('pr-tabs-header');
    if (prTabsHeader) {
        prTabsHeader.querySelectorAll('.tab-btn').forEach(btn => {
            btn.onclick = () => {
                prTabsHeader.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                document.querySelectorAll('#publico-renda-section .tab-content').forEach(c => {
                    c.style.display = 'none';
                    c.classList.remove('active');
                });
                const target = document.getElementById(`tab-${btn.dataset.tab}`);
                if (target) {
                    target.style.display = 'block';
                    target.classList.add('active');
                    // Reset manual sort when switching to these specific tabs to trigger auto-sort
                    if (btn.dataset.tab === 'maiores-publicos' || btn.dataset.tab === 'menores-publicos') {
                        state.sortConfig.tableId = null;
                        state.sortConfig.column = null;
                    }
                    renderPublicoRenda(btn.dataset.tab);
                }
            };
        });
    }

    const fTemp = document.getElementById('pr-filter-temporada')?.value;
    const fComp = document.getElementById('pr-filter-campeonato')?.value;
    const fAdv = document.getElementById('pr-filter-adversario')?.value;
    const fEst = document.getElementById('pr-filter-estadio')?.value;

    let jogosMandante = (state.jogos || []).filter(j => j.casa === 'Atlético' || j.casa === 'Atlético-MG');

    // Aplicar Filtros
    if(fTemp) jogosMandante = jogosMandante.filter(j => j.temporada.toLowerCase().includes(fTemp.toLowerCase()));
    if(fComp) jogosMandante = jogosMandante.filter(j => j.campeonato.toLowerCase().includes(fComp.toLowerCase()));
    if(fAdv) jogosMandante = jogosMandante.filter(j => j.fora.toLowerCase().includes(fAdv.toLowerCase()));
    if(fEst) jogosMandante = jogosMandante.filter(j => j.estadio.toLowerCase().includes(fEst.toLowerCase()));

    if (tabId === 'hist-temporada') {
        const agrp = {};
        jogosMandante.forEach(j => {
            const temp = j.temporada;
            if (!agrp[temp]) agrp[temp] = { temporada: temp, jogos: 0, v: 0, e: 0, d: 0, gm: 0, gs: 0, pTotal: 0, rTotal: 0, jP: 0, jR: 0, menorP: Infinity, maiorP: -Infinity, menorR: Infinity, maiorR: -Infinity };
            const isCasa = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
            const gM = parseInt(isCasa ? j.golsCasa : j.golsFora) || 0;
            const gS = parseInt(isCasa ? j.golsFora : j.golsCasa) || 0;
            agrp[temp].jogos++;
            if (gM > gS) agrp[temp].v++; else if (gM === gS) agrp[temp].e++; else agrp[temp].d++;
            agrp[temp].gm += gM; agrp[temp].gs += gS;
            
            if (j.publico && j.publico !== 'N/I' && !j.portoesFechados) {
                const p = typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, '')) || 0;
                if (p > 0) {
                    agrp[temp].pTotal += p; agrp[temp].jP++;
                    if (p < agrp[temp].menorP) agrp[temp].menorP = p;
                    if (p > agrp[temp].maiorP) agrp[temp].maiorP = p;
                }
            }
            if (j.renda && j.renda !== 'N/I' && !j.portoesFechados) {
                const r = parseCurrency(j.renda);
                if (r > 0) {
                    agrp[temp].rTotal += r; agrp[temp].jR++;
                    if (r < agrp[temp].menorR) agrp[temp].menorR = r;
                    if (r > agrp[temp].maiorR) agrp[temp].maiorR = r;
                }
            }
        });

        const rows = Object.values(agrp).map(v => ({
            ...v,
            aprov: (v.jogos > 0 ? ((v.v * 3 + v.e) / (v.jogos * 3)) * 100 : 0),
            mediaP: (v.jP > 0 ? v.pTotal / v.jP : 0),
            mediaR: (v.jR > 0 ? v.rTotal / v.jR : 0),
            ticket: (v.pTotal > 0 ? v.rTotal / v.pTotal : 0)
        }));

        const sortedRows = sortInternal(rows, 'table-hist-temporada');
        
        const tbody = document.querySelector('#tab-hist-temporada tbody');
        if (tbody) {
            tbody.innerHTML = sortedRows.map(v => `
                <tr>
                    <td style="font-weight: 600; color: var(--primary-color);">${v.temporada}</td>
                    <td class="val-highlight">${v.jogos}</td>
                    <td style="color:#2ecc71; font-weight:bold;">${v.v}</td>
                    <td style="color:#f1c40f; font-weight:bold;">${v.e}</td>
                    <td style="color:#e74c3c; font-weight:bold;">${v.d}</td>
                    <td>${v.gm}</td>
                    <td>${v.gs}</td>
                    <td style="font-weight: 700;">${v.aprov.toFixed(1)}%</td>
                    <td class="val-highlight">${Math.round(v.mediaP).toLocaleString('pt-BR')}</td>
                    <td>${formatCurrency(v.mediaR)}</td>
                    <td>${formatCurrency(v.ticket)}</td>
                    <td>${v.menorP === Infinity ? '0' : v.menorP.toLocaleString('pt-BR')}</td>
                    <td>${formatCurrency(v.menorR === Infinity ? 0 : v.menorR)}</td>
                    <td>${v.maiorP === -Infinity ? '0' : v.maiorP.toLocaleString('pt-BR')}</td>
                    <td>${formatCurrency(v.maiorR === -Infinity ? 0 : v.maiorR)}</td>
                </tr>
            `).join('');
        }
    } else if (tabId === 'maiores-publicos' || tabId === 'menores-publicos') {
        const list = jogosMandante.map(j => {
            const isNI = j.publico === 'N/I';
            const p = isNI ? 0 : (typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, '')) || 0);
            const rNI = j.renda === 'N/I';
            const r = rNI ? 0 : parseCurrency(j.renda);
            
            return { 
                temporada: j.temporada, 
                adversario: j.fora, 
                competicao: j.campeonato, 
                publico: p, 
                renda: r,
                rendaNI: rNI,
                publicoNI: isNI,
                ticket: (p > 0 && !isNaN(r)) ? r / p : 0,
                dataRaw: j.data
            };
        }).filter(item => !item.publicoNI && item.publico > 0); // Somente jogos com público informado e maior que zero entram no ranking

        const tableId = `table-${tabId}`;
        const sortedList = sortInternal(list, tableId);

        // Force auto-sort if no manual sort
        if (state.sortConfig.tableId !== tableId) {
            if (tabId === 'maiores-publicos') sortedList.sort((a, b) => b.publico - a.publico);
            else sortedList.sort((a, b) => a.publico - b.publico);
        }

        const top50 = sortedList.slice(0, 50);
        const tbody = document.querySelector(`#${tableId} tbody`);
        if (tbody) {
            tbody.innerHTML = top50.map((v, i) => {
                const rank = i + 1;
                const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : 'rank-other';
                const rendaDisplay = v.rendaNI ? '<span style="color:var(--text-muted); font-style:italic;">Não informada</span>' : formatCurrency(v.renda);
                
                return `
                    <tr>
                        <td><div class="rank-badge ${rankClass}">${rank}º</div></td>
                        <td>${v.temporada}</td>
                        <td style="font-weight: 600; color: var(--text-main);">${v.adversario}</td>
                        <td>${v.competicao}</td>
                        <td class="val-highlight">${v.publico.toLocaleString('pt-BR')}</td>
                        <td>${rendaDisplay}</td>
                        <td>${v.ticket > 0 ? formatCurrency(v.ticket) : (v.rendaNI ? '-' : 'R$ 0,00')}</td>
                    </tr>
                `;
            }).join('');
        }
    } else if (tabId === 'estat-estadios') {
        const estStats = {};
        jogosMandante.forEach(j => {
            const est = j.estadio;
            if (!est) return;
            if (!estStats[est]) estStats[est] = { nome: est, jogos: 0, v: 0, e: 0, d: 0, gm: 0, gs: 0, pTotal: 0, rTotal: 0, jP: 0, jR: 0, menorP: Infinity, maiorP: -Infinity, menorR: Infinity, maiorR: -Infinity };
            const gC = parseInt(j.golsCasa) || 0;
            const gF = parseInt(j.golsFora) || 0;
            estStats[est].jogos++;
            if (gC > gF) estStats[est].v++; else if (gC === gF) estStats[est].e++; else estStats[est].d++;
            estStats[est].gm += gC; estStats[est].gs += gF;
            
            if (j.publico && j.publico !== 'N/I') {
                const p = typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, '')) || 0;
                estStats[est].pTotal += p; estStats[est].jP++;
                if (p < estStats[est].menorP) estStats[est].menorP = p;
                if (p > estStats[est].maiorP) estStats[est].maiorP = p;
            }
            if (j.renda && j.renda !== 'N/I') {
                const r = parseCurrency(j.renda);
                estStats[est].rTotal += r; estStats[est].jR++;
                if (r < estStats[est].menorR) estStats[est].menorR = r;
                if (r > estStats[est].maiorR) estStats[est].maiorR = r;
            }
        });

        const container = document.getElementById('cards-estat-estadios');
        container.className = 'estadios-grid-5';
        container.innerHTML = '';

        Object.values(estStats).forEach(s => {
            const estObj = state.estadios.find(e => e.nome === s.nome);
            const rawEstFoto = estObj?.foto || '';
            const foto = isCadastroMediaUsable(rawEstFoto) ? rawEstFoto : CADASTRO_AVATAR_PLACEHOLDER;
            const aprov = (s.jogos > 0 ? ((s.v * 3 + s.e) / (s.jogos * 3)) * 100 : 0);

            const card = document.createElement('div');
            card.className = 'card';
            card.style.cssText = 'padding:0; overflow:hidden; cursor:pointer;';
            card.innerHTML = `
                <img src="${foto}"${estObj?.id != null ? ` data-media-table="estadios" data-media-id="${estObj.id}"` : ''} style="width:100%; height:180px; object-fit:cover;" onerror="this.src='${CADASTRO_AVATAR_PLACEHOLDER}'">
                <div style="padding:1.5rem;">
                    <h3 style="margin-bottom:1rem; border-bottom:2px solid var(--primary-color); display:inline-block;">${s.nome}</h3>
                    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:0.5rem; font-size:0.85rem;">
                        <span><strong>Jogos:</strong> ${s.jogos}</span>
                        <span><strong>Aprov:</strong> ${aprov.toFixed(1)}%</span>
                        <span><strong>V/E/D:</strong> ${s.v}/${s.e}/${s.d}</span>
                        <span><strong>Gols:</strong> ${s.gm}-${s.gs}</span>
                        <span><strong>Média Público:</strong> ${(s.jP > 0 ? Math.round(s.pTotal/s.jP) : 0).toLocaleString('pt-BR')}</span>
                        <span><strong>Média Renda:</strong> ${formatCurrency(s.jR > 0 ? s.rTotal/s.jR : 0)}</span>
                        <span><strong>Ticket Médio:</strong> ${formatCurrency(s.pTotal > 0 ? s.rTotal/s.pTotal : 0)}</span>
                    </div>
                    <div style="margin-top:1rem; padding-top:1rem; border-top:1px solid #eee; display:grid; grid-template-columns: 1fr 1fr; gap:0.5rem; font-size:0.8rem; color:var(--text-muted);">
                        <span><strong>Menor público:</strong> ${(s.menorP === Infinity ? 0 : s.menorP).toLocaleString('pt-BR')}</span>
                        <span><strong>Maior público:</strong> ${(s.maiorP === -Infinity ? 0 : s.maiorP).toLocaleString('pt-BR')}</span>
                        <span><strong>Menor renda:</strong> ${formatCurrency(s.menorR === Infinity ? 0 : s.menorR)}</span>
                        <span><strong>Maior renda:</strong> ${formatCurrency(s.maiorR === -Infinity ? 0 : s.maiorR)}</span>
                    </div>
                </div>
            `;
            // Vincula clique diretamente à função (sem onclick inline, sem depender de window.*)
            card.addEventListener('click', () => renderEstadioModal(s.nome));
            container.appendChild(card);
        });
    }
};

const renderCuriosidades = () => {
    const grid = document.getElementById('curiosidades-grid');
    if (!grid) return;

    const fCamp = document.getElementById('cur-filter-campeonato').value;
    const fTipo = document.getElementById('cur-filter-tipo').value;
    const fAdv = document.getElementById('cur-filter-adversario').value;
    const fEst = document.getElementById('cur-filter-estadio').value;
    const fAnoDe = document.getElementById('cur-filter-ano-de').value;
    const fAnoAte = document.getElementById('cur-filter-ano-ate').value;

    let filtered = [...state.jogos];
    if (fCamp) filtered = filtered.filter(j => j.campeonato === fCamp);
    if (fAdv) filtered = filtered.filter(j => j.casa === fAdv || j.fora === fAdv);
    if (fEst) filtered = filtered.filter(j => j.estadio === fEst);
    if (fAnoDe) filtered = filtered.filter(j => {
        const ano = parseInt(j.data.substring(0,4));
        return ano >= parseInt(fAnoDe);
    });
    if (fAnoAte) filtered = filtered.filter(j => {
        const ano = parseInt(j.data.substring(0,4));
        return ano <= parseInt(fAnoAte);
    });
    if (fTipo) {
        filtered = filtered.filter(jg => {
            const comp = state.competicoes.find(c => c.campeonato === jg.campeonato);
            return comp?.tipo === fTipo;
        });
    }

    // Populando filtros e autocomplete na primeira vez
    const campSel = document.getElementById('cur-filter-campeonato');
    if (campSel && campSel.options.length === 1) {
        populateFilter('cur-filter-campeonato', [...new Set(state.jogos.map(j => j.campeonato))]);
        
        const scheduleCuriosidadesRender = () => scheduleInputRender('curiosidades', renderCuriosidades);
        setupAutocomplete('cur-filter-adversario', 'adversarios', 'clube', null, scheduleCuriosidadesRender);
        setupAutocomplete('cur-filter-estadio', 'estadios', 'nome', null, scheduleCuriosidadesRender);

        ['cur-filter-campeonato', 'cur-filter-tipo'].forEach(id => {
            document.getElementById(id).addEventListener('change', scheduleCuriosidadesRender);
        });
        ['cur-filter-ano-de', 'cur-filter-ano-ate', 'cur-filter-adversario', 'cur-filter-estadio'].forEach(id => {
            document.getElementById(id).addEventListener('input', scheduleCuriosidadesRender);
        });
    }

    const formatVal = (val, type) => {
        if (type === 'money') return formatCurrency(val);
        if (type === 'number') return val.toLocaleString('pt-BR');
        return val;
    };

    const createTable = (title, data, valueKey, type = 'number', extraLabel = '', extraCols = []) => {
        return `
            <div class="stats-section detail-section-bg" style="margin:0; box-shadow: var(--shadow-sm); width:100%; border-radius:12px; overflow:hidden;">
                <div class="stats-section-title" style="padding: 1.2rem 1.5rem; background: rgba(212, 175, 55, 0.05); color: var(--primary-color); font-size: 1.15rem; font-weight: 800; letter-spacing: 0.5px; border-bottom: 1px solid rgba(212, 175, 55, 0.1); display: flex; align-items: center; gap: 0.8rem; text-transform: uppercase;">
                    <i class="fas fa-trophy" style="font-size: 1rem;"></i>
                    ${title}
                </div>
                <div class="table-responsive">
                    <table class="data-table" style="font-size:0.85rem; width:100%;">
                        <thead>
                            <tr>
                                <th style="text-align:center;">Data</th>
                                <th style="text-align:center;">Campeonato</th>
                                <th style="text-align:center;">Adversário</th>
                                ${extraCols.map(c => `<th style="text-align:center;">${c}</th>`).join('')}
                                <th style="text-align:right;">${extraLabel || 'Valor'}</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.slice(0, 5).map(j => {
                                const adv = j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? j.fora : j.casa;
                                const val = j[valueKey] !== undefined ? formatVal(j[valueKey], type) : (j.sortVal !== undefined ? formatVal(j.sortVal, type) : '-');
                                return `
                                    <tr>
                                        <td>${j.data.split('-').reverse().join('/')}</td>
                                        <td>${j.campeonato}</td>
                                        <td><strong>${adv}</strong></td>
                                        ${extraCols.map(c => {
                                            const label = c.toLowerCase();
                                            let key = '';
                                            if (label === 'estádio') key = 'estadio';
                                            else if (label === 'jogador') key = 'jogador';
                                            else if (label === 'placar') key = 'placar';
                                            
                                            const cellVal = j[key] || '-';
                                            return `<td>${cellVal}</td>`;
                                        }).join('')}
                                        <td style="text-align:right; font-weight:bold; color:var(--primary-color);">${val}</td>
                                    </tr>
                                `;
                            }).join('')}
                            ${data.length === 0 ? `<tr><td colspan="${4 + extraCols.length}" style="text-align:center; padding:1.5rem; color:var(--text-muted);">Nenhum registro encontrado com os filtros aplicados.</td></tr>` : ''}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    };

    // 1. Maiores e Menores Públicos (Apenas mandante)
    const publicosBase = filtered.filter(j => (j.casa === 'Atlético' || j.casa === 'Atlético-MG') && j.publico && j.publico !== 'N/I' && !j.portoesFechados);
    
    const maioresPublicos = [...publicosBase]
        .map(j => ({ ...j, sortVal: parseInt(j.publico) || 0 }))
        .filter(j => j.sortVal > 0)
        .sort((a, b) => b.sortVal - a.sortVal);

    const menoresPublicos = [...publicosBase]
        .map(j => ({ ...j, sortVal: parseInt(j.publico) || 0 }))
        .filter(j => j.sortVal > 0)
        .sort((a, b) => a.sortVal - b.sortVal);

    // 2. Maiores e Menores Rendas (Apenas mandante)
    const rendasBase = filtered.filter(j => (j.casa === 'Atlético' || j.casa === 'Atlético-MG') && j.renda && j.renda !== 'N/I' && !j.portoesFechados);
    
    const maioresRendas = [...rendasBase]
        .map(j => ({ ...j, sortVal: parseCurrency(j.renda) }))
        .filter(j => j.sortVal > 0)
        .sort((a, b) => b.sortVal - a.sortVal);

    const menoresRendas = [...rendasBase]
        .map(j => ({ ...j, sortVal: parseCurrency(j.renda) }))
        .filter(j => j.sortVal > 0)
        .sort((a, b) => a.sortVal - b.sortVal);

    // 3. Jogadores com mais gols (Recorde Individual)
    const recordeGolsIndiv = [];
    filtered.forEach(j => {
        (j.lineupGalo || []).forEach(p => {
            if (p.golsCount > 0) {
                recordeGolsIndiv.push({
                    data: j.data,
                    casa: j.casa,
                    fora: j.fora,
                    campeonato: j.campeonato,
                    jogador: p.jogador,
                    sortVal: p.golsCount
                });
            }
        });
    });
    recordeGolsIndiv.sort((a, b) => b.sortVal - a.sortVal || new Date(b.data) - new Date(a.data));

    // 4. Maiores Vitórias e Derrotas
    const maioresVitorias = [...filtered]
        .map(j => {
            const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
            const gGalo = parseInt(isGaloMandante ? j.golsCasa : j.golsFora) || 0;
            const gAdv = parseInt(isGaloMandante ? j.golsFora : j.golsCasa) || 0;
            const saldo = gGalo - gAdv;
            return { ...j, sortVal: saldo, gGalo, placar: `${gGalo} x ${gAdv}` };
        })
        .filter(j => j.sortVal > 0)
        .sort((a, b) => b.sortVal - a.sortVal || b.gGalo - a.gGalo);

    const maioresDerrotas = [...filtered]
        .map(j => {
            const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
            const gGalo = parseInt(isGaloMandante ? j.golsCasa : j.golsFora) || 0;
            const gAdv = parseInt(isGaloMandante ? j.golsFora : j.golsCasa) || 0;
            const saldo = gAdv - gGalo;
            return { ...j, sortVal: saldo, gAdv, placar: `${gGalo} x ${gAdv}` };
        })
        .filter(j => j.sortVal > 0)
        .sort((a, b) => b.sortVal - a.sortVal || b.gAdv - a.gAdv);

    // 5. Mais Gols Marcados e Sofridos
    const maisGolsMarcados = [...filtered]
        .map(j => {
            const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
            return { ...j, sortVal: parseInt(isGaloMandante ? j.golsCasa : j.golsFora) || 0 };
        })
        .sort((a, b) => b.sortVal - a.sortVal);

    const maisGolsSofridos = [...filtered]
        .map(j => {
            const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
            return { ...j, sortVal: parseInt(isGaloMandante ? j.golsFora : j.golsCasa) || 0 };
        })
        .sort((a, b) => b.sortVal - a.sortVal);

    // 6. Cartões
    const cartoesStats = (field, team) => {
        return [...filtered]
            .map(j => {
                const list = team === 'galo' ? (j.cartoesGalo || []) : (j.cartoesAdv || []);
                const count = list.reduce((acc, c) => acc + (parseInt(c[field]) || 0), 0);
                return { ...j, sortVal: count };
            })
            .sort((a, b) => b.sortVal - a.sortVal);
    };

    grid.innerHTML = `
        ${createTable('Maiores Públicos', maioresPublicos, 'sortVal', 'number', 'Público', ['Estádio'])}
        ${createTable('Menores Públicos', menoresPublicos, 'sortVal', 'number', 'Público', ['Estádio'])}
        ${createTable('Maiores Rendas', maioresRendas, 'sortVal', 'money', 'Renda', ['Estádio'])}
        ${createTable('Menores Rendas', menoresRendas, 'sortVal', 'money', 'Renda', ['Estádio'])}
        ${createTable('Jogadores com mais gols em um único jogo', recordeGolsIndiv, 'sortVal', 'number', 'Gols', ['Jogador'])}
        ${createTable('Maiores Vitórias', maioresVitorias, 'placar', 'string', 'Placar')}
        ${createTable('Maiores Derrotas', maioresDerrotas, 'placar', 'string', 'Placar')}
        ${createTable('Mais Gols Marcados', maisGolsMarcados, 'sortVal', 'number', 'Gols')}
        ${createTable('Mais Gols Sofridos', maisGolsSofridos, 'sortVal', 'number', 'Gols')}
        ${createTable('Mais Amarelos Recebidos', cartoesStats('amarelo', 'galo'), 'sortVal', 'number', 'Cartões')}
        ${createTable('Mais Vermelhos Recebidos', cartoesStats('red', 'galo'), 'sortVal', 'number', 'Cartões')}
        ${createTable('Mais Amarelos do Adversário', cartoesStats('amarelo', 'adv'), 'sortVal', 'number', 'Cartões')}
        ${createTable('Mais Vermelhos do Adversário', cartoesStats('red', 'adv'), 'sortVal', 'number', 'Cartões')}
    `;
};



window.clearCurFilters = () => {
    ['cur-filter-campeonato', 'cur-filter-tipo', 'cur-filter-adversario', 'cur-filter-estadio', 'cur-filter-ano-de', 'cur-filter-ano-ate'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    renderCuriosidades();
};

window.clearAdvFilters = () => {
    const ids = ['adv-filter-temporada', 'adv-filter-campeonato', 'adv-filter-adversario', 'adv-filter-estadio'];
    ids.forEach(id => { if (document.getElementById(id)) document.getElementById(id).value = ''; });
    renderAdversariosPage();
};

const renderClubeStats = () => {
    setupAutocomplete('adv-filter-temporada', 'jogos', 'temporada', null, renderClubeStats);
    setupAutocomplete('adv-filter-campeonato', 'jogos', 'campeonato', null, renderClubeStats);
    setupAutocomplete('adv-filter-adversario', 'adversarios', 'clube', null, renderClubeStats);
    setupAutocomplete('adv-filter-estadio', 'estadios', 'nome', null, renderClubeStats);

    const container = document.getElementById('cards-estat-adversarios');
    if (!container) return;

    const fTemp = document.getElementById('adv-filter-temporada')?.value;
    const fComp = document.getElementById('adv-filter-campeonato')?.value;
    const fAdv = document.getElementById('adv-filter-adversario')?.value;
    const fEst = document.getElementById('adv-filter-estadio')?.value;

    let filteredJogos = state.jogos;

    if(fTemp) filteredJogos = filteredJogos.filter(j => j.temporada.toLowerCase().includes(fTemp.toLowerCase()));
    if(fComp) filteredJogos = filteredJogos.filter(j => j.campeonato.toLowerCase().includes(fComp.toLowerCase()));
    if(fAdv) filteredJogos = filteredJogos.filter(j => (j.fora.toLowerCase().includes(fAdv.toLowerCase()) || j.casa.toLowerCase().includes(fAdv.toLowerCase())));
    if(fEst) filteredJogos = filteredJogos.filter(j => j.estadio.toLowerCase().includes(fEst.toLowerCase()));

    const advStats = {};

    filteredJogos.forEach(j => {
        const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
        if (!isGaloMandante && j.fora !== 'Atlético' && j.fora !== 'Atlético-MG') return;
        
        const advName = isGaloMandante ? j.fora : j.casa;
        if (!advStats[advName]) {
            const advObj = state.adversarios.find(a => a.clube === advName);
            advStats[advName] = {
                id: advObj?.id ?? null,
                nome: advName,
                estado: advObj?.estado || '-',
                pais: advObj?.pais || '-',
                escudo: isCadastroMediaUsable(advObj?.escudo) ? advObj.escudo : CADASTRO_CLUB_PLACEHOLDER,
                jogos: 0, v: 0, e: 0, d: 0, gm: 0, gs: 0, pts: 0,
                pTotal: 0, jP: 0, rTotal: 0, jR: 0, cs: 0, cg: 0
            };
        }
        
        const s = advStats[advName];
        s.jogos++;
        const galoGols = parseInt(isGaloMandante ? j.golsCasa : j.golsFora) || 0;
        const advGols = parseInt(isGaloMandante ? j.golsFora : j.golsCasa) || 0;
        s.gm += galoGols;
        s.gs += advGols;

        if (galoGols > advGols) { s.v++; s.pts += 3; }
        else if (galoGols === advGols) { s.e++; s.pts += 1; }
        else s.d++;

        if (advGols === 0) s.cs++;
        if (galoGols === 0) s.cg++;

        if (j.publico && j.publico !== 'N/I' && !j.portoesFechados) {
            const p = typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, '')) || 0;
            if (p > 0) { s.pTotal += p; s.jP++; }
        }
        if (j.renda && j.renda !== 'N/I' && !j.portoesFechados) {
            const r = parseCurrency(j.renda);
            if (r > 0) { s.rTotal += r; s.jR++; }
        }
    });

    const list = Object.values(advStats).sort((a, b) => b.jogos - a.jogos);
    const rowsPerPage = 40;
    const totalPages = Math.ceil(list.length / rowsPerPage);
    if (state.advClubePage > totalPages) state.advClubePage = 1;
    const page = state.advClubePage;
    const paginated = list.slice((page - 1) * rowsPerPage, page * rowsPerPage);

    container.className = 'adversarios-grid';
    container.innerHTML = paginated.map(s => {
        const aprov = s.jogos > 0 ? ((s.pts / (s.jogos * 3)) * 100).toFixed(1) : 0;
        return `
            <div class="adversario-stat-card" onclick="renderAdversarioPRModal('${s.nome.replace(/'/g, "\\'")}')">
                <div class="adversario-header">
                    <img src="${s.escudo}"${s.id != null ? ` data-media-table="adversarios" data-media-id="${s.id}"` : ''} alt="${s.nome}" onerror="this.src='${CADASTRO_CLUB_PLACEHOLDER}'">
                    <div>
                        <h3>${s.nome}</h3>
                        <div style="font-size:0.75rem; color:var(--text-muted);">${s.estado} | ${s.pais}</div>
                    </div>
                </div>
                <div class="adv-stats-body">
                    <div class="adv-stat-item"><strong>Jogos</strong><span>${s.jogos}</span></div>
                    <div class="adv-stat-item"><strong>Aproveitamento</strong><span>${aprov}%</span></div>
                    <div class="adv-stat-item"><strong>V/E/D</strong><span>${s.v}/${s.e}/${s.d}</span></div>
                    <div class="adv-stat-item"><strong>Gols M/S</strong><span>${s.gm}/${s.gs}</span></div>
                    <div class="adv-stat-item" title="Clean Sheets"><strong>Clean Sheets</strong><span style="color:#27ae60;">${s.cs}</span></div>
                    <div class="adv-stat-item" title="Clean Goals"><strong>Clean Goals</strong><span style="color:#e67e22;">${s.cg}</span></div>
                    <div class="adv-stat-item"><strong>Méd. Público</strong><span>${(s.jP > 0 ? Math.round(s.pTotal/s.jP).toLocaleString('pt-BR') : 0)}</span></div>
                    <div class="adv-stat-item"><strong>Méd. Renda</strong><span>${formatCurrency(s.jR > 0 ? s.rTotal/s.jR : 0)}</span></div>
                </div>
            </div>
        `;
    }).join('');

    // Paginação
    const paginDiv = document.getElementById('adv-clube-pagination');
    if (paginDiv) {
        if (totalPages > 1) {
            paginDiv.style.display = 'flex';
            paginDiv.innerHTML = `
                <button class="page-btn" onclick="state.advClubePage=${page-1}; renderClubeStats();" ${page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
                <span style="font-weight:600; color:var(--text-main);">Página ${page} de ${totalPages} <span style="color:var(--text-muted); font-size:0.85rem;">(${list.length} clubes)</span></span>
                <button class="page-btn" onclick="state.advClubePage=${page+1}; renderClubeStats();" ${page >= totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
            `;
        } else {
            paginDiv.style.display = 'none';
        }
    }
};

window.changeAdvTab = (tab) => {
    state.advTab = tab;

    // Esconder todas as abas de conteúdo
    const allContents = document.querySelectorAll('#adversarios-section .tab-content');
    allContents.forEach(c => {
        c.classList.remove('active');
        c.style.display = 'none';
    });

    // Remover active de todos os botões de aba
    document.querySelectorAll('#adversarios-section .tabs-container .tab-btn').forEach(b => b.classList.remove('active'));

    if (tab === 'clubes') {
        const btn = document.getElementById('btn-adv-tab-clubes');
        const content = document.getElementById('tab-content-clubes');
        if (btn) btn.classList.add('active');
        if (content) { content.classList.add('active'); content.style.display = 'block'; }
        renderClubeStats();
    } else {
        const btn = document.getElementById('btn-adv-tab-tecnicos');
        const content = document.getElementById('tab-content-tecnicos');
        if (btn) btn.classList.add('active');
        if (content) { content.classList.add('active'); content.style.display = 'block'; }
        renderTecnicoStats();
    }
};

const renderTecnicoStats = () => {
    const tbody = document.getElementById('table-body-tecnicos-adv');
    if (!tbody) return;

    setupAutocomplete('adv-tec-filter-temporada', 'jogos', 'temporada', null, () => { state.advTecPage = 1; renderTecnicoStats(); });
    setupAutocomplete('adv-tec-filter-tecnico', 'jogos', 'tecnicoAdv', null, () => { state.advTecPage = 1; renderTecnicoStats(); });
    setupAutocomplete('adv-tec-filter-clube', 'adversarios', 'clube', null, () => { state.advTecPage = 1; renderTecnicoStats(); });

    const minJogosEl = document.getElementById('adv-tec-filter-min-jogos');
    if (minJogosEl && !minJogosEl._listenerAdded) {
        minJogosEl._listenerAdded = true;
        minJogosEl.addEventListener('input', () => {
            state.advTecPage = 1;
            scheduleInputRender('adversarios-tecnicos', renderTecnicoStats);
        });
    }

    const fTemp = document.getElementById('adv-tec-filter-temporada')?.value;
    const fTec = document.getElementById('adv-tec-filter-tecnico')?.value;
    const fClube = document.getElementById('adv-tec-filter-clube')?.value;
    const fMinJogos = parseInt(document.getElementById('adv-tec-filter-min-jogos')?.value) || 0;

    let filteredJogos = state.jogos;
    if(fTemp) filteredJogos = filteredJogos.filter(j => j.temporada.toLowerCase().includes(fTemp.toLowerCase()));
    if(fTec) filteredJogos = filteredJogos.filter(j => j.tecnicoAdv && j.tecnicoAdv.toLowerCase().includes(fTec.toLowerCase()));
    if(fClube) filteredJogos = filteredJogos.filter(j => (j.casa.toLowerCase().includes(fClube.toLowerCase()) || j.fora.toLowerCase().includes(fClube.toLowerCase())));

    const tecStats = {};

    filteredJogos.forEach(j => {
        if (!j.tecnicoAdv) return;
        const tec = j.tecnicoAdv;
        const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
        const advClube = isGaloMandante ? j.fora : j.casa;
        
        if (!tecStats[tec]) {
            tecStats[tec] = {
                tecnico: tec,
                totalClubes: new Set(),
                jogos: 0,
                v: 0, e: 0, d: 0,
                gm: 0, gs: 0
            };
        }

        const s = tecStats[tec];
        s.totalClubes.add(advClube);
        s.jogos++;

        const galoGols = parseInt(isGaloMandante ? j.golsCasa : j.golsFora) || 0;
        const advGols = parseInt(isGaloMandante ? j.golsFora : j.golsCasa) || 0;

        // Perspectiva do Galo (Atlético)
        s.gm += galoGols;
        s.gs += advGols;

        if (galoGols > advGols) s.v++;
        else if (galoGols === advGols) s.e++;
        else s.d++;
    });

    let statsArr = Object.values(tecStats).map(s => {
        const pts = (s.v * 3) + s.e;
        return {
            ...s,
            clubesCount: s.totalClubes.size,
            aprov: s.jogos > 0 ? ((pts / (s.jogos * 3)) * 100).toFixed(1) : 0,
            medGM: s.jogos > 0 ? (s.gm / s.jogos).toFixed(2) : 0,
            medGS: s.jogos > 0 ? (s.gs / s.jogos).toFixed(2) : 0
        };
    });

    // Filtro de mínimo de jogos
    if (fMinJogos > 0) statsArr = statsArr.filter(s => s.jogos >= fMinJogos);

    // Ordenação automática por número de jogos (maior para menor)
    statsArr.sort((a, b) => b.jogos - a.jogos);

    const sorted = sortInternal(statsArr, 'table-tecnicos-adv');

    // Paginação 50 a 50
    const rowsPerPage = 50;
    const totalPages = Math.ceil(sorted.length / rowsPerPage);
    if (state.advTecPage > totalPages) state.advTecPage = 1;
    const page = state.advTecPage;
    const paginated = sorted.slice((page - 1) * rowsPerPage, page * rowsPerPage);

    tbody.innerHTML = paginated.map(s => `
        <tr onclick="showTecnicoJogos('${s.tecnico.replace(/'/g, "\\'")}', event)" style="cursor:pointer;" title="Clique para ver os jogos contra este técnico">
            <td><strong>${s.tecnico}</strong></td>
            <td>${s.clubesCount}</td>
            <td>${s.jogos}</td>
            <td style="color:#27ae60; font-weight:bold;">${s.v}</td>
            <td>${s.e}</td>
            <td style="color:#e74c3c; font-weight:bold;">${s.d}</td>
            <td>${s.gm}</td>
            <td>${s.gs}</td>
            <td style="font-weight:bold;">${s.aprov}%</td>
            <td>${s.medGM}</td>
            <td>${s.medGS}</td>
        </tr>
    `).join('');

    // Renderizar paginação
    const paginDiv = document.getElementById('adv-tec-pagination');
    if (paginDiv) {
        if (totalPages > 1) {
            paginDiv.style.display = 'flex';
            paginDiv.innerHTML = `
                <button class="page-btn" onclick="state.advTecPage=${page-1}; renderTecnicoStats();" ${page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
                <span style="font-weight:600; color:var(--text-main);">Página ${page} de ${totalPages} <span style="color:var(--text-muted); font-size:0.85rem;">(${sorted.length} técnicos)</span></span>
                <button class="page-btn" onclick="state.advTecPage=${page+1}; renderTecnicoStats();" ${page >= totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
            `;
        } else {
            paginDiv.style.display = 'none';
            paginDiv.innerHTML = `<span style="color:var(--text-muted); font-size:0.85rem;">${sorted.length} técnico(s)</span>`;
            if (sorted.length > 0) paginDiv.style.display = 'flex';
        }
    }
};

window.showTecnicoJogos = (tecnicoNome, event) => {
    const row = event.currentTarget.closest('tr');
    const existing = document.getElementById(`tec-detail-${tecnicoNome.replace(/\s+/g, '-')}`);
    document.querySelectorAll('.tr-detail-row-tec').forEach(r => r.remove());
    if (existing) return;

    const tecGames = state.jogos.filter(j => j.tecnicoAdv === tecnicoNome).sort((a,b) => new Date(b.data) - new Date(a.data));

    const html = `
        <tr id="tec-detail-${tecnicoNome.replace(/\s+/g, '-')}" class="tr-detail-row-tec">
            <td colspan="12">
                <div class="tr-detail-container" style="background:var(--bg-color); border:1px solid var(--border-color); padding:1rem; animation: slideDown 0.3s ease;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:1rem;">
                        <h4 style="margin:0;">Jogos de ${tecnicoNome} contra o Atlético</h4>
                        <button class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <table class="stats-table">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Temporada</th>
                                <th>Campeonato</th>
                                <th>Equipe Técnico</th>
                                <th>Placar</th>
                                <th>Estádio</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${tecGames.map(j => {
                                const isGaloMandante = j.casa === 'Atlético' || j.casa === 'Atlético-MG';
                                const tecEquipe = isGaloMandante ? j.fora : j.casa;
                                const placar = isGaloMandante ? `${j.golsFora} x ${j.golsCasa}` : `${j.golsCasa} x ${j.golsFora}`; // Perspectiva do Técnico
                                return `
                                    <tr>
                                        <td>${j.data.split('-').reverse().join('/')}</td>
                                        <td>${j.temporada}</td>
                                        <td>${j.campeonato}</td>
                                        <td><strong>${tecEquipe}</strong></td>
                                        <td style="font-weight:bold;">${placar}</td>
                                        <td>${j.estadio}</td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', html);
};

window.renderAdversariosPage = () => {
    if (state.advTab === 'clubes') {
        renderClubeStats();
    } else {
        renderTecnicoStats();
    }
};

// ============================================================
// PÁGINA DEDICADA: TÉCNICOS DO ATLÉTICO (PASSAGENS INDIVIDUAIS)
// ============================================================
const COACH_FALLBACK_AVATAR = 'https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp&f=y';
const INTERIM_MAX_GAMES = 3;
const SUSPENSION_BRIDGE_MAX_DAYS = 60;

const calculateCoachTenure = (firstDateStr, lastDateStr) => {
    const firstMs = parseGameDateUTC(firstDateStr);
    const lastMs = parseGameDateUTC(lastDateStr);
    if (firstMs === null || lastMs === null || lastMs <= firstMs) {
        return { diffDays: 0, tempoMeses: 0, tempoAnos: 0, tempoAnosLabel: '0a0m' };
    }

    const diffDays = (lastMs - firstMs) / 86400000;
    const start = new Date(firstMs);
    const end = new Date(lastMs);
    const y1 = start.getUTCFullYear();
    const m1 = start.getUTCMonth();
    const d1 = start.getUTCDate();
    const y2 = end.getUTCFullYear();
    const m2 = end.getUTCMonth();
    const d2 = end.getUTCDate();

    let wholeMonths = (y2 - y1) * 12 + (m2 - m1);
    let remainingDays = d2 - d1;

    if (remainingDays < 0) {
        wholeMonths -= 1;
        const prevMonthLastDay = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
        const clampedStartDay = Math.min(d1, prevMonthLastDay);
        remainingDays = (prevMonthLastDay - clampedStartDay) + d2;
    }

    const tempoMeses = Math.max(0, wholeMonths + (remainingDays >= 15 ? 1 : 0));
    const anosInt = Math.floor(tempoMeses / 12);
    const mesesRest = tempoMeses % 12;
    const tempoAnos = tempoMeses / 12;
    const tempoAnosLabel = `${anosInt}a${mesesRest}m`;

    return { diffDays, tempoMeses, tempoAnos, tempoAnosLabel };
};

const escapeTecnicoHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parseGameDateUTC = (dateStr) => {
    if (!dateStr) return null;
    const str = String(dateStr).trim();
    let match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    match = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (match) return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    const parsed = Date.parse(str);
    return Number.isFinite(parsed) ? parsed : null;
};

const formatDateBR = (dateStr) => {
    if (!dateStr) return 'N/I';
    const str = String(dateStr).trim();
    const match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) return `${match[3].padStart(2, '0')}/${match[2].padStart(2, '0')}/${match[1]}`;
    return str;
};

const getGameSeasonYear = (game) => {
    const fromField = parseInt(game?.temporada, 10);
    if (Number.isFinite(fromField) && fromField > 0) return fromField;
    const fromDate = parseInt(String(game?.data || '').substring(0, 4), 10);
    return Number.isFinite(fromDate) && fromDate > 0 ? fromDate : 0;
};

const getValidAtleticoCoachName = (rawName) => {
    const cleaned = String(rawName || '').trim();
    if (!cleaned) return '';
    const norm = normalizeString(cleaned);
    if (norm === 'n/i' || norm === 'ni' || norm === 'nao identificado' || norm === 'desconhecido' || norm === '-') {
        return '';
    }
    return cleaned;
};

const findCoachPhotoCandidates = (coachName, temporadaInicial = null, temporadaFinal = null) => {
    const targetKey = normalizeString(coachName);
    if (!targetKey || !Array.isArray(state.jogadores)) return [];
    const tokenize = (text) => normalizeString(text).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

    let matches = state.jogadores.filter(p => normalizeString(p?.nome_guerra) === targetKey);
    if (!matches.length) {
        const targetTokens = tokenize(coachName);
        if (targetTokens.length) {
            matches = state.jogadores.filter(p => {
                const fullText = normalizeString(`${p?.nome_guerra || ''} ${p?.nome_completo || ''} ${p?.observacao || ''}`).replace(/[^a-z0-9\s]/g, ' ');
                return targetTokens.every(token => fullText.includes(token));
            });
        }
    }
    if (!matches.length) {
        // Fallback para apelido x nome real (ex.: "Turco Mohamed" no jogo x "Antônio Mohamed" no cadastro)
        const distinctiveTokens = tokenize(coachName).filter(t => t.length >= 4);
        const coachPool = state.jogadores.filter(p => normalizeString(p?.posicao) === 'tecnico');
        for (const token of distinctiveTokens) {
            const byToken = coachPool.filter(p => {
                const fullText = normalizeString(`${p?.nome_guerra || ''} ${p?.nome_completo || ''} ${p?.observacao || ''}`).replace(/[^a-z0-9\s]/g, ' ');
                return fullText.split(/\s+/).includes(token);
            });
            if (!byToken.length) continue;
            const inRange = (temporadaInicial && temporadaFinal)
                ? byToken.filter(p => {
                    const y = parseInt(p.temporada, 10) || 0;
                    return y >= temporadaInicial && y <= temporadaFinal;
                })
                : [];
            const narrowed = inRange.length ? inRange : byToken;
            const uniqueIdentities = new Set(narrowed.map(p => p.id_jogador ? `g:${p.id_jogador}` : `n:${normalizeString(p.nome_guerra || p.nome_completo)}`));
            if (uniqueIdentities.size === 1) {
                matches = byToken;
                break;
            }
        }
    }
    if (!matches.length) return [];

    // Inclui registros irmãos do mesmo id_jogador caso a foto tenha sido salva em outra temporada
    const globalIds = new Set(matches.map(p => p.id_jogador).filter(Boolean).map(String));
    if (globalIds.size) {
        const seenIds = new Set(matches.map(p => String(p.id)));
        state.jogadores.forEach(p => {
            if (p?.id_jogador && globalIds.has(String(p.id_jogador)) && !seenIds.has(String(p.id))) {
                matches.push(p);
                seenIds.add(String(p.id));
            }
        });
    }

    const scoreCandidate = (p) => {
        let score = 0;
        if (normalizeString(p.posicao) === 'tecnico') score += 10000;
        const season = parseInt(p.temporada, 10) || 0;
        if (temporadaInicial && temporadaFinal && season >= temporadaInicial && season <= temporadaFinal) {
            score += 5000;
        }
        return score + season;
    };

    return [...matches].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
};

const loadFirstUsableCoachPhoto = async (candidates, imgElements) => {
    if (!candidates?.length || !imgElements?.length || !window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) return;
    for (const candidate of candidates) {
        if (candidate?.id == null) continue;
        try {
            const loaded = await requestMedia('jogadores', candidate.id);
            if (isUsableMediaSrc(loaded)) {
                imgElements.forEach(img => {
                    if (img && img.isConnected) img.src = loaded;
                });
                return;
            }
        } catch (err) {
            // Tenta próximo candidato se disponível
        }
    }
};

const buildAtleticoCoachStints = (jogos) => {
    if (!Array.isArray(jogos) || jogos.length === 0) return [];

    // Ordena todos os jogos cronologicamente (data ascendente; desempate por id)
    const chronological = jogos
        .map((game, index) => ({
            game,
            dateMs: parseGameDateUTC(game?.data),
            season: getGameSeasonYear(game),
            idNum: Number(game?.id) || index
        }))
        .sort((a, b) => {
            const aKey = a.dateMs !== null ? a.dateMs : Date.UTC(a.season || 0, 0, 1);
            const bKey = b.dateMs !== null ? b.dateMs : Date.UTC(b.season || 0, 0, 1);
            if (aKey !== bKey) return aKey - bKey;
            return a.idNum - b.idNum;
        });

    // Agrupa sequências consecutivas por técnico (jogos sem técnico entram como key: null)
    const rawRuns = [];
    chronological.forEach(item => {
        const coachName = getValidAtleticoCoachName(item.game?.tecnicoGalo);
        const coachKey = coachName ? normalizeString(coachName) : null;
        const last = rawRuns[rawRuns.length - 1];
        if (last && last.key === coachKey) {
            last.items.push(item);
        } else {
            rawRuns.push({ key: coachKey, nome: coachName, items: [item] });
        }
    });

    // Descarta sequências com <= 3 jogos (interinos / substituições pontuais / lacunas curtas)
    const significantRuns = rawRuns.filter(run => run.items.length > INTERIM_MAX_GAMES);

    // Se um técnico teve uma ausência pontual de 1-3 jogos (ex.: suspensão) e retomou logo em seguida,
    // une os blocos adjacentes na mesma passagem; passagens separadas por outro técnico ou longo intervalo permanecem distintas.
    const mergedRuns = [];
    significantRuns.forEach(run => {
        if (run.key === null) {
            mergedRuns.push(run);
            return;
        }
        const prev = mergedRuns[mergedRuns.length - 1];
        if (prev && prev.key === run.key) {
            const prevDated = prev.items.filter(i => i.dateMs !== null);
            const nextDated = run.items.filter(i => i.dateMs !== null);
            const prevLastMs = prevDated.length ? prevDated[prevDated.length - 1].dateMs : null;
            const nextFirstMs = nextDated.length ? nextDated[0].dateMs : null;
            const gapDays = (prevLastMs !== null && nextFirstMs !== null)
                ? (nextFirstMs - prevLastMs) / 86400000
                : Infinity;
            if (gapDays <= SUSPENSION_BRIDGE_MAX_DAYS) {
                prev.items.push(...run.items);
                return;
            }
        }
        mergedRuns.push({ key: run.key, nome: run.nome, items: [...run.items] });
    });

    const validStints = mergedRuns.filter(run => run.key !== null);
    const coachTotals = new Map();
    validStints.forEach(stint => {
        coachTotals.set(stint.key, (coachTotals.get(stint.key) || 0) + 1);
    });

    const coachCounter = new Map();
    return validStints.map((stint, idx) => {
        const passagemNum = (coachCounter.get(stint.key) || 0) + 1;
        coachCounter.set(stint.key, passagemNum);
        const totalPassagens = coachTotals.get(stint.key) || 1;

        const datedItems = stint.items.filter(i => i.dateMs !== null);
        const firstDated = datedItems[0] || null;
        const lastDated = datedItems[datedItems.length - 1] || null;
        const firstDateStr = firstDated?.game?.data || '';
        const lastDateStr = lastDated?.game?.data || '';
        const { diffDays, tempoMeses, tempoAnos, tempoAnosLabel } = calculateCoachTenure(firstDateStr, lastDateStr);

        const seasons = stint.items.map(i => i.season).filter(y => y > 0);
        const temporadaInicial = seasons.length ? Math.min(...seasons) : 0;
        const temporadaFinal = seasons.length ? Math.max(...seasons) : 0;

        return {
            stintId: `${stint.key}-${passagemNum}-${idx}`,
            key: stint.key,
            nome: stint.nome,
            passagemNum,
            totalPassagens,
            firstDateStr,
            lastDateStr,
            diffDays,
            tempoMeses,
            tempoAnos,
            tempoAnosLabel,
            temporadaInicial,
            temporadaFinal,
            games: stint.items.map(i => i.game)
        };
    });
};

const filterAndAggregateCoachStints = (stints, filters = {}) => {
    const fTemporada = String(filters.temporada || '').trim();
    const rawTempMin = String(filters.temporadaMin ?? '').trim();
    const rawTempMax = String(filters.temporadaMax ?? '').trim();
    const tempMin = /^\d{4}$/.test(rawTempMin) ? parseInt(rawTempMin, 10) : null;
    const tempMax = /^\d{4}$/.test(rawTempMax) ? parseInt(rawTempMax, 10) : null;
    const fCampeonato = normalizeString(filters.campeonato || '').trim();
    const fTecnico = normalizeString(filters.tecnico || '').trim();
    const fUnidade = filters.periodoUnidade === 'anos' ? 'anos' : 'meses';
    const rawMin = String(filters.periodoMin ?? '').trim();
    const rawMax = String(filters.periodoMax ?? '').trim();
    const minVal = rawMin !== '' ? parseFloat(rawMin.replace(',', '.')) : null;
    const maxVal = rawMax !== '' ? parseFloat(rawMax.replace(',', '.')) : null;

    const results = [];
    stints.forEach(stint => {
        if (fTecnico && !normalizeString(stint.nome).includes(fTecnico)) return;

        const displayedDuration = fUnidade === 'anos'
            ? stint.tempoAnos
            : stint.tempoMeses;
        if (minVal !== null && !isNaN(minVal) && displayedDuration < minVal) return;
        if (maxVal !== null && !isNaN(maxVal) && displayedDuration > maxVal) return;

        const matchedGames = stint.games.filter(g => {
            const seasonYear = getGameSeasonYear(g);
            if (fTemporada && String(seasonYear) !== fTemporada) return false;
            if (tempMin !== null && !isNaN(tempMin) && seasonYear < tempMin) return false;
            if (tempMax !== null && !isNaN(tempMax) && seasonYear > tempMax) return false;
            if (fCampeonato && !normalizeString(g.campeonato || '').includes(fCampeonato)) return false;
            return true;
        });

        if (matchedGames.length === 0) return;

        let jogos = 0, v = 0, e = 0, d = 0, gm = 0, gs = 0, points = 0, cs = 0, cg = 0;
        const campeonatosMap = {};

        matchedGames.forEach(g => {
            const isCasa = isAtletico(g.casa);
            const galoGols = parseInt(isCasa ? g.golsCasa : g.golsFora, 10) || 0;
            const advGols = parseInt(isCasa ? g.golsFora : g.golsCasa, 10) || 0;
            jogos++;
            gm += galoGols;
            gs += advGols;
            if (galoGols > advGols) { v++; points += 3; }
            else if (galoGols === advGols) { e++; points += 1; }
            else d++;
            if (advGols === 0) cs++;
            if (galoGols === 0) cg++;

            const campName = g.campeonato || 'Outros';
            if (!campeonatosMap[campName]) {
                campeonatosMap[campName] = { nome: campName, jogos: 0, v: 0, e: 0, d: 0, gm: 0, gs: 0, points: 0, cs: 0, cg: 0 };
            }
            const sc = campeonatosMap[campName];
            sc.jogos++;
            sc.gm += galoGols;
            sc.gs += advGols;
            if (galoGols > advGols) { sc.v++; sc.points += 3; }
            else if (galoGols === advGols) { sc.e++; sc.points += 1; }
            else sc.d++;
            if (advGols === 0) sc.cs++;
            if (galoGols === 0) sc.cg++;
        });

        results.push({
            ...stint,
            jogos,
            v,
            e,
            d,
            gm,
            gs,
            saldo: gm - gs,
            aproveitamento: jogos > 0 ? (points / (jogos * 3)) * 100 : 0,
            cs,
            cg,
            mediaGM: jogos > 0 ? gm / jogos : 0,
            mediaGS: jogos > 0 ? gs / jogos : 0,
            campeonatos: Object.values(campeonatosMap).map(c => ({
                ...c,
                saldo: c.gm - c.gs,
                aproveitamento: c.jogos > 0 ? ((c.points / (c.jogos * 3)) * 100).toFixed(2) : '0.00'
            }))
        });
    });

    return results;
};

let lastRenderedTecnicosRows = new Map();

const populateSelectPreserveValue = (selectId, values, emptyLabel) => {
    const el = document.getElementById(selectId);
    if (!el) return;
    const currentVal = el.value;
    const existingOpts = Array.from(el.options).slice(1).map(o => o.value);
    const isSame = existingOpts.length === values.length && values.every((v, idx) => String(v) === existingOpts[idx]);
    if (isSame && el.options.length > 0) return;

    el.innerHTML = `<option value="">${emptyLabel}</option>` +
        values.map(v => `<option value="${escapeTecnicoHtml(v)}" ${String(v) === currentVal ? 'selected' : ''}>${escapeTecnicoHtml(v)}</option>`).join('');
};

const bindInlineTypeahead = (inputId, getCandidates) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    el._getTypeaheadCandidates = getCandidates;
    if (el.dataset.inlineTypeaheadBound) return;
    el.dataset.inlineTypeaheadBound = 'true';

    el.addEventListener('input', (event) => {
        const inputType = event?.inputType || '';
        if (inputType.startsWith('delete')) return;
        const typed = el.value;
        if (!typed) return;
        const selectionAtEnd = typeof el.selectionStart !== 'number'
            || (el.selectionStart === typed.length && el.selectionEnd === typed.length);
        if (!selectionAtEnd) return;

        const normTyped = normalizeString(typed);
        const candidates = typeof el._getTypeaheadCandidates === 'function' ? el._getTypeaheadCandidates() : [];
        const match = candidates.find(candidate => normalizeString(candidate).startsWith(normTyped));
        if (!match || match.length <= typed.length) return;

        el.value = match;
        if (typeof el.setSelectionRange === 'function') {
            el.setSelectionRange(typed.length, match.length);
        }
    });
};

const updateTecnicosKpiCards = (rows) => {
    const totalEl = document.getElementById('tec-kpi-total');
    const totalSubEl = document.getElementById('tec-kpi-total-sub');
    const mediaEl = document.getElementById('tec-kpi-tempo-medio');
    const mediaSubEl = document.getElementById('tec-kpi-tempo-medio-sub');
    const umAnoEl = document.getElementById('tec-kpi-um-ano-mais');
    const umAnoSubEl = document.getElementById('tec-kpi-um-ano-mais-sub');
    const maiorEl = document.getElementById('tec-kpi-maior-duracao');
    const maiorSubEl = document.getElementById('tec-kpi-maior-duracao-sub');
    if (!totalEl && !mediaEl && !umAnoEl && !maiorEl) return;

    const total = rows.length;
    const uniqueCoaches = new Set(rows.map(r => r.key)).size;
    if (totalEl) totalEl.textContent = String(total);
    if (totalSubEl) {
        totalSubEl.textContent = total > 0 && uniqueCoaches !== total
            ? `${uniqueCoaches} ${uniqueCoaches === 1 ? 'nome distinto' : 'nomes distintos'}`
            : (total === 1 ? '1 passagem' : `${total} passagens`);
    }

    const avgMonths = total > 0
        ? rows.reduce((sum, r) => sum + (Number(r.tempoMeses) || 0), 0) / total
        : 0;
    if (mediaEl) mediaEl.textContent = `${avgMonths.toFixed(1)} meses`;
    if (mediaSubEl) {
        const roundedAvg = Math.round(avgMonths);
        mediaSubEl.textContent = total > 0
            ? `~${Math.floor(roundedAvg / 12)}a${roundedAvg % 12}m por passagem`
            : '';
    }

    const oneYearOrMore = rows.filter(r => (Number(r.tempoMeses) || 0) >= 12).length;
    if (umAnoEl) umAnoEl.textContent = String(oneYearOrMore);
    if (umAnoSubEl) {
        const pct = total > 0 ? (oneYearOrMore / total) * 100 : 0;
        umAnoSubEl.textContent = total > 0 ? `${pct.toFixed(1)}% do total` : '';
    }

    let longest = null;
    rows.forEach(r => {
        if (!longest
            || r.tempoMeses > longest.tempoMeses
            || (r.tempoMeses === longest.tempoMeses && r.diffDays > longest.diffDays)
            || (r.tempoMeses === longest.tempoMeses && r.diffDays === longest.diffDays && r.jogos > longest.jogos)) {
            longest = r;
        }
    });
    if (maiorEl) {
        maiorEl.textContent = longest ? longest.tempoAnosLabel : '-';
    }
    if (maiorSubEl) {
        if (longest) {
            const passText = longest.totalPassagens > 1 ? ` (${longest.passagemNum}ª pass.)` : '';
            maiorSubEl.textContent = `${longest.tempoMeses} meses • ${longest.nome}${passText}`;
            maiorSubEl.title = `${longest.tempoMeses} meses • ${longest.nome}${passText}`;
        } else {
            maiorSubEl.textContent = '';
            maiorSubEl.removeAttribute('title');
        }
    }
};

const renderTecnicosPage = () => {
    const tbody = document.getElementById('table-body-tecnicos-atletico');
    if (!tbody) return;

    const allStints = buildAtleticoCoachStints(state.jogos);

    // Popula fontes digitáveis com autocomplete + autopreenchimento inline
    const seasons = [...new Set(allStints.flatMap(s => s.games.map(getGameSeasonYear)).filter(y => y > 0))]
        .sort((a, b) => b - a)
        .map(String);
    state.tecnicosTemporadasList = seasons.map(valor => ({ valor }));

    const camps = [...new Set(allStints.flatMap(s => s.games.map(g => g.campeonato).filter(Boolean)))]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    state.tecnicosCampeonatosList = camps.map(nome => ({ nome }));

    const coachNames = [...new Set(allStints.map(s => s.nome))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    state.tecnicosAtleticoList = coachNames.map(nome => ({ nome }));

    const onAutocompleteSelect = () => {
        state.tecnicosPage = 1;
        renderTecnicosPage();
    };
    setupAutocomplete('tec-filter-temporada-min', 'tecnicosTemporadasList', 'valor', null, onAutocompleteSelect, false);
    setupAutocomplete('tec-filter-temporada-max', 'tecnicosTemporadasList', 'valor', null, onAutocompleteSelect, false);
    setupAutocomplete('tec-filter-campeonato', 'tecnicosCampeonatosList', 'nome', null, onAutocompleteSelect, false);
    setupAutocomplete('tec-filter-tecnico', 'tecnicosAtleticoList', 'nome', null, onAutocompleteSelect, false);

    // Registra autopreenchimento inline DEPOIS do setupAutocomplete para a lista suspensa enxergar o prefixo digitado
    bindInlineTypeahead('tec-filter-temporada-min', () => (state.tecnicosTemporadasList || []).map(item => item.valor));
    bindInlineTypeahead('tec-filter-temporada-max', () => (state.tecnicosTemporadasList || []).map(item => item.valor));
    bindInlineTypeahead('tec-filter-campeonato', () => (state.tecnicosCampeonatosList || []).map(item => item.nome));
    bindInlineTypeahead('tec-filter-tecnico', () => (state.tecnicosAtleticoList || []).map(item => item.nome));

    // Vincula eventos de filtro uma única vez
    const section = document.getElementById('tecnicos-section');
    if (section && !section.dataset.tecPageBound) {
        document.getElementById('tec-filter-periodo-unidade')?.addEventListener('change', () => {
            state.tecnicosPage = 1;
            renderTecnicosPage();
        });
        ['tec-filter-temporada-min', 'tec-filter-temporada-max', 'tec-filter-campeonato', 'tec-filter-tecnico', 'tec-filter-periodo-min', 'tec-filter-periodo-max'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                const onInput = () => {
                    state.tecnicosPage = 1;
                    scheduleInputRender('tecnicos-page', renderTecnicosPage);
                };
                el.addEventListener('input', onInput);
                el.addEventListener('change', onInput);
            }
        });
        section.dataset.tecPageBound = 'true';
    }

    const filters = {
        temporadaMin: document.getElementById('tec-filter-temporada-min')?.value || '',
        temporadaMax: document.getElementById('tec-filter-temporada-max')?.value || '',
        campeonato: document.getElementById('tec-filter-campeonato')?.value || '',
        tecnico: document.getElementById('tec-filter-tecnico')?.value || '',
        periodoMin: document.getElementById('tec-filter-periodo-min')?.value || '',
        periodoMax: document.getElementById('tec-filter-periodo-max')?.value || '',
        periodoUnidade: document.getElementById('tec-filter-periodo-unidade')?.value || 'meses'
    };

    const rows = filterAndAggregateCoachStints(allStints, filters);

    // Ordenação padrão: mais jogos -> maior tempo no clube -> melhor aproveitamento
    rows.sort((a, b) => (b.jogos - a.jogos) || (b.tempoMeses - a.tempoMeses) || (b.aproveitamento - a.aproveitamento));
    const sorted = sortInternal(rows, 'table-tecnicos-atletico');

    updateTecnicosKpiCards(sorted);
    lastRenderedTecnicosRows = new Map(sorted.map(item => [item.stintId, item]));

    // Paginação 50 por página
    const rowsPerPage = 50;
    const totalPages = Math.ceil(sorted.length / rowsPerPage);
    state.tecnicosPage = Math.min(Math.max(state.tecnicosPage || 1, 1), totalPages || 1);
    const startIdx = (state.tecnicosPage - 1) * rowsPerPage;
    const paginated = sorted.slice(startIdx, startIdx + rowsPerPage);

    const pendingPhotos = new Map();

    if (paginated.length === 0) {
        tbody.innerHTML = '<tr><td colspan="18" style="text-align:center; padding:2rem; color:var(--text-muted);">Nenhuma passagem de técnico encontrada para os filtros selecionados.</td></tr>';
    } else {
        tbody.innerHTML = paginated.map((t, index) => {
            const rankPos = startIdx + index + 1;
            const candidates = findCoachPhotoCandidates(t.nome, t.temporadaInicial, t.temporadaFinal);
            const readyCandidate = candidates.find(c => isUsableMediaSrc(c.foto));
            const photoUrl = readyCandidate ? readyCandidate.foto : COACH_FALLBACK_AVATAR;
            const photoKey = `${t.key}|${t.temporadaInicial}-${t.temporadaFinal}`;
            if (!readyCandidate && candidates.length) {
                pendingPhotos.set(photoKey, candidates);
            }
            const passagemBadge = t.totalPassagens > 1
                ? `<span class="tecnico-passagem-badge">${t.passagemNum}ª passagem</span>`
                : '';

            return `
                <tr onclick="window.showTecnicoPassagemDetail('${escapeTecnicoHtml(t.stintId)}', this)" style="cursor:pointer;" title="Clique para ver detalhes desta passagem">
                    <td class="tecnico-rank-cell">${rankPos}º</td>
                    <td>
                        <img src="${photoUrl}" class="tecnico-photo-thumb" data-tecnico-photo-key="${escapeTecnicoHtml(photoKey)}" alt="${escapeTecnicoHtml(t.nome)}" onerror="this.src='${COACH_FALLBACK_AVATAR}'">
                    </td>
                    <td style="text-align:left; font-weight:bold; color:var(--primary-color); white-space:nowrap;">
                        ${escapeTecnicoHtml(t.nome)}${passagemBadge}
                    </td>
                    <td>${t.tempoMeses}</td>
                    <td>${t.tempoAnosLabel}</td>
                    <td>${t.temporadaInicial || '-'}</td>
                    <td>${t.temporadaFinal || '-'}</td>
                    <td style="font-weight:bold;">${t.jogos}</td>
                    <td><span class="win-text">${t.v}</span></td>
                    <td><span class="draw-text">${t.e}</span></td>
                    <td>${t.gm}</td>
                    <td>${t.gs}</td>
                    <td style="font-weight:bold;">${t.saldo > 0 ? '+' : ''}${t.saldo}</td>
                    <td style="font-weight:bold;">${t.aproveitamento.toFixed(2)}%</td>
                    <td style="color:var(--primary-color); font-weight:bold;">${t.cs}</td>
                    <td style="color:#e67e22; font-weight:bold;">${t.cg}</td>
                    <td>${t.mediaGM.toFixed(2)}</td>
                    <td>${t.mediaGS.toFixed(2)}</td>
                </tr>
            `;
        }).join('');
    }

    if (pendingPhotos.size && window.EstatleticoSync?.MEDIA_COLUMN?.jogadores) {
        pendingPhotos.forEach((candidates, photoKey) => {
            const imgs = Array.from(tbody.querySelectorAll(`img[data-tecnico-photo-key="${photoKey.replace(/"/g, '\\"')}"]`));
            if (imgs.length) void loadFirstUsableCoachPhoto(candidates, imgs);
        });
    }

    const paginDiv = document.getElementById('tecnicos-atletico-pagination');
    if (paginDiv) {
        if (totalPages > 1) {
            paginDiv.style.display = 'flex';
            paginDiv.innerHTML = `
                <button class="page-btn" onclick="state.tecnicosPage=${state.tecnicosPage - 1}; renderTecnicosPage();" ${state.tecnicosPage <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
                <span style="font-weight:600; color:var(--text-main);">Página ${state.tecnicosPage} de ${totalPages} <span style="color:var(--text-muted); font-size:0.85rem;">(${sorted.length} passagens)</span></span>
                <button class="page-btn" onclick="state.tecnicosPage=${state.tecnicosPage + 1}; renderTecnicosPage();" ${state.tecnicosPage >= totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
            `;
        } else if (sorted.length > 0) {
            paginDiv.style.display = 'flex';
            paginDiv.innerHTML = `<span style="color:var(--text-muted); font-size:0.85rem;">${sorted.length} ${sorted.length === 1 ? 'passagem' : 'passagens'}</span>`;
        } else {
            paginDiv.style.display = 'none';
            paginDiv.innerHTML = '';
        }
    }

    const legendEl = document.getElementById('tecnicos-atletico-legend');
    if (legendEl) {
        legendEl.innerHTML = renderTableLegend(['J', 'V', 'E', 'GM', 'GS', 'SG', 'Aprov', 'CS', 'CG', 'MGm', 'MGs']);
    }
};

window.showTecnicoPassagemDetail = (stintId, row) => {
    const detailId = `detail-passagem-${stintId.replace(/[^a-z0-9_-]/gi, '-')}`;
    const existing = document.getElementById(detailId);
    document.querySelectorAll('.detail-row-tecnico-passagem').forEach(r => r.remove());
    if (existing) return;

    const stint = lastRenderedTecnicosRows.get(stintId);
    if (!stint) return;

    const periodLabel = `${formatDateBR(stint.firstDateStr)} a ${formatDateBR(stint.lastDateStr)}`;
    const passagemLabel = stint.totalPassagens > 1 ? ` (${stint.passagemNum}ª passagem)` : '';

    const detailHtml = `
        <tr class="detail-row-tecnico-passagem" id="${detailId}">
            <td colspan="18" style="padding:1.25rem; text-align:left;">
                <div class="tr-detail-container" style="background:var(--bg-color); border:1px solid var(--border-color); padding:1rem; border-radius:8px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:1rem;">
                        <div>
                            <h4 style="margin:0; color:var(--primary-color);">${escapeTecnicoHtml(stint.nome)}${passagemLabel}</h4>
                            <p style="margin:0.25rem 0 0; font-size:0.85rem; color:var(--text-muted);">
                                Período: <strong>${periodLabel}</strong> (${Math.round(stint.diffDays)} dias) • Derrotas: <strong class="loss-text">${stint.d}</strong>
                            </p>
                        </div>
                        <button type="button" class="btn-icon" onclick="this.closest('tr').remove()"><i class="fas fa-times"></i></button>
                    </div>
                    <table class="stats-table" style="font-size:0.85rem;">
                        <thead>
                            <tr>
                                <th style="text-align:left;">Campeonato</th>
                                <th>J</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>SG</th><th>Aprov.</th>
                                <th style="color:var(--primary-color);">CS</th>
                                <th style="color:#e67e22;">CG</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${stint.campeonatos.sort((a, b) => b.jogos - a.jogos).map(c => `
                                <tr>
                                    <td style="text-align:left;"><strong>${escapeTecnicoHtml(c.nome)}</strong></td>
                                    <td>${c.jogos}</td>
                                    <td><span class="win-text">${c.v}</span></td>
                                    <td><span class="draw-text">${c.e}</span></td>
                                    <td><span class="loss-text">${c.d}</span></td>
                                    <td>${c.gm}</td>
                                    <td>${c.gs}</td>
                                    <td>${c.saldo > 0 ? '+' : ''}${c.saldo}</td>
                                    <td><strong>${c.aproveitamento}%</strong></td>
                                    <td style="color:var(--primary-color); font-weight:bold;">${c.cs}</td>
                                    <td style="color:#e67e22; font-weight:bold;">${c.cg}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
    `;
    row.insertAdjacentHTML('afterend', detailHtml);
};

window.clearTecnicosPageFilters = () => {
    ['tec-filter-temporada-min', 'tec-filter-temporada-max', 'tec-filter-campeonato', 'tec-filter-tecnico', 'tec-filter-periodo-min', 'tec-filter-periodo-max'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const unitEl = document.getElementById('tec-filter-periodo-unidade');
    if (unitEl) unitEl.value = 'meses';
    state.tecnicosPage = 1;
    renderTecnicosPage();
};

let advModalPage = 1;
const advRowsPerPage = 20;

const renderAdversarioPRModal = (clubeNome) => {
    advModalPage = 1;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'adv-pr-modal-overlay';
    overlay.style.display = 'flex';
    overlay.style.zIndex = '4000';
    
    overlay.innerHTML = `
        <div class="modal-content" style="padding: 2rem; width: 95%; max-width: 1200px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 1.5rem;">
                <h2 style="margin:0;">Jogos contra: ${clubeNome}</h2>
                <button class="btn-icon" onclick="this.closest('.modal-overlay').remove()"><i class="fas fa-times" style="font-size:1.5rem;"></i></button>
            </div>

            <div id="adv-modal-games-container" style="width: 100%; border: none;">
                <!-- Jogos serão renderizados aqui -->
            </div>
            
            <div id="adv-modal-pagination" class="pagination-controls">
                <!-- Paginação será renderizada aqui -->
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    updateAdversarioModalGames(clubeNome);
};

window.updateAdversarioModalGames = (clubeNome) => {
    let filtered = state.jogos.filter(j => 
        (j.fora === clubeNome && (j.casa === 'Atlético' || j.casa === 'Atlético-MG')) || 
        (j.casa === clubeNome && (j.fora === 'Atlético' || j.fora === 'Atlético-MG'))
    );

    filtered.sort((a,b) => new Date(b.data) - new Date(a.data));

    const totalPages = Math.ceil(filtered.length / advRowsPerPage);
    const start = (advModalPage - 1) * advRowsPerPage;
    const paginated = filtered.slice(start, start + advRowsPerPage);

    const container = document.getElementById('adv-modal-games-container');
    container.innerHTML = `
        <table class="premium-table">
            <thead>
                <tr>
                    <th>Data</th>
                    <th>Competição</th>
                    <th style="text-align:right;">Casa</th>
                    <th style="text-align:center;">Placar</th>
                    <th>Fora</th>
                    <th>Público</th>
                    <th>Renda</th>
                    <th>Estádio</th>
                </tr>
            </thead>
            <tbody>
                ${paginated.map(j => `
                    <tr style="cursor: pointer;" onclick="showJogoDetail(${j.id}, event)">
                        <td>${j.data.split('-').reverse().join('/')}</td>
                        <td>${j.campeonato}</td>
                        <td style="text-align:right;">${j.casa}</td>
                        <td style="font-weight:bold; text-align:center;">${j.golsCasa} x ${j.golsFora}</td>
                        <td>${j.fora}</td>
                        <td class="val-highlight">${(j.publico && j.publico !== 'N/I' && !j.portoesFechados) ? parseInt(j.publico).toLocaleString('pt-BR') : (j.portoesFechados ? 'P.F.' : 'N/I')}</td>
                        <td>${(j.renda && j.renda !== 'N/I' && !j.portoesFechados) ? formatCurrency(j.renda) : (j.portoesFechados ? '0' : 'N/I')}</td>
                        <td>${j.estadio || '-'}</td>
                    </tr>
                `).join('')}
                ${filtered.length === 0 ? '<tr><td colspan="6" style="text-align:center; padding:2rem;">Nenhum jogo encontrado com os filtros aplicados.</td></tr>' : ''}
            </tbody>
        </table>
        ${renderTableLegend(['J'])}
    `;

    const paginContainer = document.getElementById('adv-modal-pagination');
    paginContainer.innerHTML = `
        <button class="page-btn" ${advModalPage === 1 ? 'disabled' : ''} onclick="changeAdvModalPage('${clubeNome.replace(/'/g, "\\'")}', ${advModalPage - 1})">Anterior</button>
        <span style="font-weight:600;">Página ${advModalPage} de ${totalPages || 1}</span>
        <button class="page-btn" ${advModalPage === totalPages || totalPages === 0 ? 'disabled' : ''} onclick="changeAdvModalPage('${clubeNome.replace(/'/g, "\\'")}', ${advModalPage + 1})">Próxima</button>
    `;
};

window.changeAdvModalPage = (clubeNome, page) => {
    advModalPage = page;
    updateAdversarioModalGames(clubeNome);
};

window.renderAdversarioPRModal = renderAdversarioPRModal;


function sortInternal(data, tableId) {
    if (state.sortConfig.tableId === tableId && state.sortConfig.column) {
        const { column, direction } = state.sortConfig;
        
        // Rodada/fase é texto livre: ordem natural (2ª antes de 10ª, depois as fases).
        if (column === 'rodada') {
            const sign = direction === 'asc' ? 1 : -1;
            return data.sort((a, b) => sign * String(a.rodada || '').localeCompare(String(b.rodada || ''), 'pt-BR', { numeric: true, sensitivity: 'base' }));
        }

        data.sort((a, b) => {
            let valA = a[column];
            let valB = b[column];

            // Helper to extract numeric value from formatted strings
            const getSortValue = (v) => {
                if (v === undefined || v === null) return -Infinity;
                if (typeof v === 'number') return v;
                
                let s = String(v).toLowerCase();
                
                // Moeda/Preço
                if (s.includes('r$') || s.includes('%')) {
                    return parseCurrency(s);
                }
                
                // Placar (ex: "2x1") -> retorna o saldo do placar para ordenação aproximada ou o primeiro valor
                if (s.includes('x') && /^\d+x\d+$/.test(s.replace(/\s/g, ''))) {
                    const parts = s.split('x');
                    return parseInt(parts[0]) * 100 + parseInt(parts[1]); // Ordena pelo primeiro gol, depois pelo segundo
                }

                // Data (YYYY-MM-DD ou DD/MM/YYYY)
                if (/^\d{4}-\d{2}-\d{2}/.test(s)) return new Date(s).getTime();
                if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) {
                    const p = s.split('/');
                    return new Date(`${p[2]}-${p[1]}-${p[0]}`).getTime();
                }

                // Tenta converter qualquer string numérica
                const cleanNum = s.replace(/[^\d.-]/g, '');
                if (cleanNum !== '' && !isNaN(cleanNum)) return parseFloat(cleanNum);

                return s;
            };

            const sortA = getSortValue(valA);
            const sortB = getSortValue(valB);

            if (typeof sortA === 'string' && typeof sortB === 'string') {
                return direction === 'asc' ? sortA.localeCompare(sortB) : sortB.localeCompare(sortA);
            }

            return direction === 'asc' ? (sortA > sortB ? 1 : -1) : (sortA < sortB ? 1 : -1);
        });
    }
    return data;
};

function sortTable(event, column, type) {
    const th = event.currentTarget;
    const table = th.closest('table');
    const tableId = table.id;

    if (state.sortConfig.column === column && state.sortConfig.tableId === tableId) {
        state.sortConfig.direction = state.sortConfig.direction === 'asc' ? 'desc' : 'asc';
    } else {
        state.sortConfig.column = column;
        state.sortConfig.direction = 'asc';
        state.sortConfig.tableId = tableId;
    }

    // Update icons
    table.querySelectorAll('th i').forEach(icon => {
        icon.className = 'fas fa-sort';
    });
    const icon = th.querySelector('i');
    if (state.sortConfig.direction === 'asc') icon.className = 'fas fa-sort-up';
    else icon.className = 'fas fa-sort-down';

    // Re-render the correct section/tab
    if (tableId === 'table-hist-temporada') renderPublicoRenda('hist-temporada');
    else if (tableId === 'table-maiores-publicos') renderPublicoRenda('maiores-publicos');
    else if (tableId === 'table-menores-publicos') renderPublicoRenda('menores-publicos');
    else if (tableId === 'jogos-table') renderJogos();
    else if (tableId === 'artilheiros-table') renderArtilheiros();
    else if (tableId === 'cartoes-table') renderCartoes();
    else if (tableId === 'arbitragem-table') renderArbitragem();
    else if (tableId === 'table-tecnicos-adv') renderTecnicoStats();
    else if (tableId === 'table-tecnicos-atletico') renderTecnicosPage();
    else if (tableId === 'table-atletico-tecnicos') renderAtleticoTecnicos(document.getElementById('stats-content-container'));
    else if (tableId === 'table-stats-fase') renderStatsPorFase(document.getElementById('stats-content-container'));
    else if (tableId === 'table-stats-coletivas' || tableId === 'table-stats-temporadas') renderStatsColetivas(document.getElementById('stats-content-container'));
};



const renderEstadioModal = (estadioNome) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.display = 'flex';
    overlay.style.zIndex = '4000';
    
    const jogosEstadio = state.jogos.filter(j => j.estadio === estadioNome && (j.casa === 'Atlético' || j.casa === 'Atlético-MG' || j.fora === 'Atlético' || j.fora === 'Atlético-MG'))
                                   .sort((a, b) => new Date(b.data) - new Date(a.data));

    window.estModalData = { jogos: jogosEstadio, page: 1, perPage: 20 };

    const processMap = (keyFn) => {
        const mapObj = {};
        jogosEstadio.forEach(j => {
            const k = keyFn(j) || 'N/I';
            if (!mapObj[k]) mapObj[k] = { nome: k, j:0, v:0, e:0, d:0, gm:0, gs:0, pts:0, p:0, jP:0, r:0, jR:0 };
            const s = mapObj[k];
            s.j++;
            const gGalo = parseInt(j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? j.golsCasa : j.golsFora) || 0;
            const gAdv = parseInt(j.casa === 'Atlético' || j.casa === 'Atlético-MG' ? j.golsFora : j.golsCasa) || 0;
            s.gm += gGalo; s.gs += gAdv;
            if(gGalo > gAdv) { s.v++; s.pts += 3; }
            else if(gGalo === gAdv) { s.e++; s.pts += 1; }
            else s.d++;
            if(j.publico && j.publico !== 'N/I' && !j.portoesFechados) {
                const pVal = typeof j.publico === 'number' ? j.publico : parseInt(String(j.publico).replace(/\D/g, ''))||0;
                if(pVal>0) { s.p += pVal; s.jP++; }
            }
            if(j.renda && j.renda !== 'N/I' && !j.portoesFechados) {
                const rVal = parseCurrency(j.renda);
                if(rVal>0) { s.r += rVal; s.jR++; }
            }
        });
        return mapObj;
    };

    const tempMap = processMap(j => j.temporada);
    const campMap = processMap(j => j.campeonato);

    const renderTable = (mapObj) => Object.values(mapObj).sort((a,b)=>b.j - a.j).map(s => {
        const aprov = s.j > 0 ? ((s.pts / (s.j*3))*100).toFixed(1) : 0;
        const mgm = s.j > 0 ? (s.gm / s.j).toFixed(2) : '0.00';
        const mp = s.jP > 0 ? Math.round(s.p/s.jP).toLocaleString('pt-BR') : 0;
        const mr = s.jR > 0 ? formatCurrency(s.r/s.jR) : formatCurrency(0);
        return `<tr>
            <td style="color:var(--primary-color); font-weight:bold;">${s.nome}</td>
            <td>${s.j}</td><td style="color:var(--success-color);">${s.v}</td><td>${s.e}</td><td style="color:#e74c3c;">${s.d}</td>
            <td>${s.gm}</td><td>${s.gs}</td>
            <td>${aprov}%</td><td>${mgm}</td>
            <td>${mp}</td><td>${mr}</td>
        </tr>`;
    }).join('');

    overlay.innerHTML = `
        <div class="modal-content" style="padding: 2rem; width: 95%; max-width: 1200px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 1.5rem;">
                <h2 style="margin:0;">Estádio: ${estadioNome}</h2>
                <button class="btn-icon" onclick="this.closest('.modal-overlay').remove()"><i class="fas fa-times" style="font-size:1.5rem;"></i></button>
            </div>

            <div class="tabs-container" id="est-modal-tabs" style="margin-bottom: 1rem;">
                <button class="tab-btn active" id="btn-est-temp" onclick="window.switchEstadioModalTab('est-temp')"><i class="fas fa-calendar-alt"></i> Temporada</button>
                <button class="tab-btn" id="btn-est-camp" onclick="window.switchEstadioModalTab('est-camp')"><i class="fas fa-trophy"></i> Campeonato</button>
                <button class="tab-btn" id="btn-est-hist" onclick="window.switchEstadioModalTab('est-hist')"><i class="fas fa-list"></i> Histórico de Jogos</button>
            </div>

            <!-- TAB TEMPORADA -->
            <div id="est-temp" class="est-modal-pane">
                <table class="data-table premium-table">
                    <thead><tr><th>Temporada</th><th>Jogos</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>Aprov</th><th>Média GM</th><th>Média Público</th><th>Média Renda</th></tr></thead>
                    <tbody>${renderTable(tempMap)}</tbody>
                </table>
            </div>

            <!-- TAB CAMPEONATO -->
            <div id="est-camp" class="est-modal-pane hidden">
                <table class="data-table premium-table">
                    <thead><tr><th>Campeonato</th><th>Jogos</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>Aprov</th><th>Média GM</th><th>Média Público</th><th>Média Renda</th></tr></thead>
                    <tbody>${renderTable(campMap)}</tbody>
                </table>
            </div>

            <!-- TAB HISTÓRICO -->
            <div id="est-hist" class="est-modal-pane hidden">
                <table class="premium-table" style="margin-bottom:1rem;">
                    <thead><tr><th>Data</th><th>Competição</th><th style="text-align:right;">Casa</th><th style="text-align:center;">Placar</th><th>Fora</th><th>Público</th><th>Renda</th></tr></thead>
                    <tbody id="est-hist-tbody"></tbody>
                </table>
                <div class="pagination-controls" style="margin-top: 1rem;">
                    <button id="est-hist-prev" class="page-btn" onclick="window.changeEstadioHistPage(-1)"><i class="fas fa-chevron-left"></i> Anterior</button>
                    <span id="est-hist-page-info" style="font-weight:600;">Página 1</span>
                    <button id="est-hist-next" class="page-btn" onclick="window.changeEstadioHistPage(1)">Próxima <i class="fas fa-chevron-right"></i></button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    window.switchEstadioModalTab('est-temp');
    window.renderEstadioHistPage();
};

window.renderEstadioModal = renderEstadioModal;
window.switchEstadioModalTab = (tabId) => {
    document.querySelectorAll('#est-modal-tabs .tab-btn').forEach(btn => btn.classList.remove('active'));
    const btn = document.getElementById(`btn-${tabId}`);
    if(btn) btn.classList.add('active');
    document.querySelectorAll('.est-modal-pane').forEach(pane => pane.classList.add('hidden'));
    const pane = document.getElementById(tabId);
    if(pane) pane.classList.remove('hidden');
};
window.renderEstadioHistPage = () => {
    const start = (window.estModalData.page - 1) * window.estModalData.perPage;
    const end = start + window.estModalData.perPage;
    const items = window.estModalData.jogos.slice(start, end);
    const tbody = document.getElementById('est-hist-tbody');
    if(!tbody) return;
    tbody.innerHTML = items.map(j => `
        <tr style="cursor: pointer;" onclick="showJogoDetail(${j.id}, event)">
            <td>${j.data.split('-').reverse().join('/')}</td>
            <td>${j.campeonato}</td>
            <td style="text-align:right;">${j.casa}</td>
            <td style="font-weight:bold; text-align:center;">${j.golsCasa} x ${j.golsFora}</td>
            <td>${j.fora}</td>
            <td class="val-highlight">${(j.publico && j.publico !== 'N/I' && !j.portoesFechados) ? parseInt(j.publico).toLocaleString('pt-BR') : (j.portoesFechados ? 'P.F.' : 'N/I')}</td>
            <td>${(j.renda && j.renda !== 'N/I' && !j.portoesFechados) ? formatCurrency(j.renda) : (j.portoesFechados ? '0' : 'N/I')}</td>
        </tr>
    `).join('') || '<tr><td colspan="7" style="text-align:center; padding:2rem;">Nenhum jogo encontrado.</td></tr>';

    const maxPage = Math.ceil(window.estModalData.jogos.length / window.estModalData.perPage) || 1;
    document.getElementById('est-hist-page-info').textContent = `Página ${window.estModalData.page} de ${maxPage}`;
    document.getElementById('est-hist-prev').disabled = window.estModalData.page === 1;
    document.getElementById('est-hist-next').disabled = window.estModalData.page >= maxPage;
};
window.changeEstadioHistPage = (dir) => {
    window.estModalData.page += dir;
    window.renderEstadioHistPage();
};


// --- Theme Management ---
window.toggleTheme = () => {
    const html = document.documentElement;
    const currentTheme = html.getAttribute('data-theme') || 'light';
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    
    html.setAttribute('data-theme', newTheme);
    localStorage.setItem('estatletico_theme', newTheme);
    updateThemeUI(newTheme);
};

const updateThemeUI = (theme) => {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    
    if (theme === 'dark') {
        btn.innerHTML = '<i class="fas fa-sun"></i><span>Tema Claro</span>';
    } else {
        btn.innerHTML = '<i class="fas fa-moon"></i><span>Tema Escuro</span>';
    }
};

// --- IndexedDB Cache Wrapper ---
const idbCache = {
    dbName: 'EstatleticoDB',
    storeName: 'cacheStore',
    init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, 1);
            request.onerror = e => reject(e.target.error);
            request.onsuccess = e => resolve(e.target.result);
            request.onupgradeneeded = e => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(this.storeName)) {
                    db.createObjectStore(this.storeName);
                }
            };
        });
    },
    async set(key, value) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(this.storeName, 'readwrite');
                tx.objectStore(this.storeName).put(value, key);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => reject(false);
            });
        } catch(e) { return false; }
    },
    async get(key) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(this.storeName, 'readonly');
                const req = tx.objectStore(this.storeName).get(key);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            });
        } catch(e) { return null; }
    },
    async delete(key) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(this.storeName, 'readwrite');
                tx.objectStore(this.storeName).delete(key);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => reject(false);
            });
        } catch(e) { return false; }
    }
};

const mediaValues = new Map();
const mediaRequests = new Map();
let mediaRerenderTimer = null;
const getMediaPlaceholder = (tableName) => tableName === 'adversarios'
    ? DEFAULT_CLUB_PHOTO
    : tableName === 'jogadores'
        ? DEFAULT_PLAYER_PHOTO
        : DEFAULT_REF_PHOTO;

const rerenderAfterMediaLoad = () => {
    // Formulários de cadastro preservam texto e imagem ainda não salvos.
    if (state.isFormActive || isCadastroFormOpen()) return;
    if (mediaRerenderTimer) clearTimeout(mediaRerenderTimer);
    mediaRerenderTimer = setTimeout(() => {
        mediaRerenderTimer = null;
        if (mediaRequests.size) {
            rerenderAfterMediaLoad();
            return;
        }
        if (!state.isFormActive && !isCadastroFormOpen()) window.dispatchEvent(new Event('hashchange'));
    }, 100);
};

const applyResolvedMediaToDom = (tableName, id, value) => {
    if (typeof document === 'undefined' || !value) return;
    if (String(value).includes('via.placeholder.com')) return;
    const safeTable = String(tableName).replace(/"/g, '\\"');
    const safeId = String(id).replace(/"/g, '\\"');
    document.querySelectorAll(`img[data-media-table="${safeTable}"][data-media-id="${safeId}"]`).forEach(img => {
        if (img && img.isConnected) {
            img.src = value;
            img.removeAttribute('data-media-pending');
        }
    });
};

const requestMedia = async (tableName, id) => {
    const syncTools = window.EstatleticoSync;
    const column = syncTools?.MEDIA_COLUMN[tableName];
    if (!column || id === undefined || id === null) return getMediaPlaceholder(tableName);
    const key = syncTools.mediaKey(tableName, id);
    if (mediaValues.has(key)) {
        const cachedInRam = mediaValues.get(key) || '';
        if (cachedInRam) applyResolvedMediaToDom(tableName, id, cachedInRam);
        return cachedInRam || getMediaPlaceholder(tableName);
    }
    if (mediaRequests.has(key)) return mediaRequests.get(key);

    const request = (async () => {
        const cached = await idbCache.get(`estatletico_media:${key}`);
        if (cached && Object.prototype.hasOwnProperty.call(cached, 'value')) {
            mediaValues.set(key, cached.value || '');
            if (cached.value) applyResolvedMediaToDom(tableName, id, cached.value);
            return cached.value || getMediaPlaceholder(tableName);
        }
        if (!supabaseClient) return getMediaPlaceholder(tableName);
        const { data, error } = await supabaseClient
            .from(tableName)
            .select(syncTools.MEDIA_COLUMN[tableName])
            .eq('id', id)
            .limit(1);
        if (error) throw error;
        const value = data?.[0]?.[column] || '';
        mediaValues.set(key, value);
        await idbCache.set(`estatletico_media:${key}`, { value });
        if (value) applyResolvedMediaToDom(tableName, id, value);
        return value || getMediaPlaceholder(tableName);
    })();
    mediaRequests.set(key, request);
    try {
        return await request;
    } finally {
        if (mediaRequests.get(key) === request) mediaRequests.delete(key);
        rerenderAfterMediaLoad();
    }
};

const invalidateMedia = (tableName, id) => {
    const syncTools = window.EstatleticoSync;
    if (!syncTools?.MEDIA_COLUMN[tableName]) return;
    const key = syncTools.mediaKey(tableName, id);
    mediaValues.delete(key);
    mediaRequests.delete(key);
    void idbCache.delete(`estatletico_media:${key}`);
};

const mediaValue = (tableName, id) => {
    const syncTools = window.EstatleticoSync;
    const key = syncTools?.mediaKey(tableName, id);
    if (key && mediaValues.has(key)) return mediaValues.get(key) || getMediaPlaceholder(tableName);
    void requestMedia(tableName, id).catch(error => console.warn('Estatlético: não foi possível carregar mídia.', error));
    return getMediaPlaceholder(tableName);
};

const attachMediaAccessors = (tableName, rows) => {
    const syncTools = window.EstatleticoSync;
    const column = syncTools?.MEDIA_COLUMN[tableName];
    if (!column || !Array.isArray(rows)) return rows;
    rows.forEach(row => {
        if (!row || row.id === undefined) return;
        const descriptor = Object.getOwnPropertyDescriptor(row, column);
        if (descriptor?.get) return;
        const key = syncTools.mediaKey(tableName, row.id);
        if (descriptor && descriptor.value !== undefined) {
            mediaValues.set(key, descriptor.value || '');
            void idbCache.set(`estatletico_media:${key}`, { value: descriptor.value || '' });
        }
        Object.defineProperty(row, column, {
            configurable: true,
            enumerable: false,
            get: () => mediaValue(tableName, row.id),
            set: value => {
                mediaValues.set(key, value || '');
                void idbCache.set(`estatletico_media:${key}`, { value: value || '' });
            }
        });
    });
    return rows;
};

const saveTableSnapshotToCache = async (table) => {
    if (!Array.isArray(state[table])) return;
    attachMediaAccessors(table, state[table]);
    const cached = await idbCache.get(window.EstatleticoData.cacheKey) || {};
    // O cache incremental guarda as tabelas dentro de `tables`, mas ainda
    // aceita o formato legado enquanto uma aba antiga estiver aberta.
    if (cached.tables) {
        await idbCache.set(window.EstatleticoData.cacheKey, {
            ...cached,
            tables: { ...cached.tables, [table]: state[table] }
        });
        return;
    }
    await idbCache.set(window.EstatleticoData.cacheKey, { ...cached, [table]: state[table] });
};

const mergeServerRowsWithLocalState = (table, serverRows) => {
    const recordsById = new Map(serverRows.map(record => [String(record.id), record]));
    (state[table] || []).forEach(localRecord => {
        const id = String(localRecord.id);
        recordsById.set(id, { ...(recordsById.get(id) || {}), ...localRecord });
    });
    return [...recordsById.values()];
};

// Atualizações em segundo plano não podem recriar um formulário de cadastro:
// recriar o DOM descarta texto, seleção e imagem que ainda não foram salvos.
// A seção de cadastros permanece no DOM com a classe "hidden" quando o usuário
// navega para outras páginas (ex.: Elenco), por isso só bloqueia se estiver visível.
const isCadastroFormOpen = () => {
    const cadastrosSection = document.getElementById('cadastros-section');
    if (!cadastrosSection || cadastrosSection.classList.contains('hidden')) return false;
    return Boolean(cadastrosSection.querySelector(
        '#form-adversarios, #form-estadios, #form-competicoes, #form-arbitros, #form-jogadores'
    ));
};

const renderChangedCadastroIfVisible = (table) => {
    const currentHash = window.location.hash.replace('#', '');
    if (!state.isFormActive && currentHash === `cadastros/${table}`) {
        if (table === 'jogadores') {
            refreshCadastroJogadoresFilterOptions();
            updateCadastroJogadoresList();
            return;
        }
        const tbody = document.getElementById(`table-body-${table}`);
        if (tbody) {
            tbody.innerHTML = renderTableRows(table);
            hydrateCadastroMediaImages(tbody);
        }
    }
};

const enrichJogos = () => {
    console.log('Estatlético: Enriquecendo lineups dos jogos...');
    const jogosComReferenciasResolvidas = [];
    state.jogos = state.jogos.map(jogo => {
        const adversarioId = jogo.adversarioId || getAdversarioDoJogo(jogo.casa, jogo.fora)?.id;
        const resolveLegacyPlayer = (registro) => getPlayerFromGameReference(registro, jogo.temporada);
        const jogoEnriquecido = {
            ...jogo,
        // Dados antigos recebem ID apenas quando a correspondência é única. Se
        // houver homônimos, o jogo deve ser aberto e o atleta escolhido de novo.
        adversarioId,
        lineupGalo: (jogo.lineupGalo || []).map(l => {
            const player = l.idJogador ? null : resolveLegacyPlayer(l);
            return {
                ...l,
                ...(player && !l.idJogador ? { idJogador: player.id_jogador } : {})
            };
        }),
        cartoesGalo: (jogo.cartoesGalo || []).map(c => {
            const player = c.idJogador ? null : resolveLegacyPlayer(c);
            return {
                ...c,
                ...(player && !c.idJogador ? { idJogador: player.id_jogador } : {})
            };
        }),
        cartoesAdv: (jogo.cartoesAdv || []).map(c => ({ ...c, adversarioId: c.adversarioId || adversarioId }))
        };
        const recebeuNovaReferencia = !jogo.adversarioId && jogoEnriquecido.adversarioId
            || (jogo.lineupGalo || []).some((l, index) => !l.idJogador && jogoEnriquecido.lineupGalo[index]?.idJogador)
            || (jogo.cartoesGalo || []).some((c, index) => !c.idJogador && jogoEnriquecido.cartoesGalo[index]?.idJogador)
            || (jogo.cartoesAdv || []).some((c, index) => !c.adversarioId && jogoEnriquecido.cartoesAdv[index]?.adversarioId);
        const todasReferenciasResolvidas = Boolean(jogoEnriquecido.adversarioId)
            && jogoEnriquecido.lineupGalo.every(l => l.idJogador)
            && jogoEnriquecido.cartoesGalo.every(c => c.idJogador)
            && jogoEnriquecido.cartoesAdv.every(c => c.adversarioId);
        if (recebeuNovaReferencia && todasReferenciasResolvidas) jogosComReferenciasResolvidas.push(jogoEnriquecido);
        return jogoEnriquecido;
    });
    return jogosComReferenciasResolvidas;
};

const persistResolvedGameReferences = async (jogos) => {
    if (!jogos.length || !supabaseClient || !isAdmin()) return;
    const payload = jogos.map(({ lineupGalo = [], ...jogo }) => ({
        ...jogo,
        lineupGalo: lineupGalo.map(({ foto, jogadorId, ...jogador }) => jogador),
        cartoesGalo: (jogo.cartoesGalo || []).map(({ jogadorId, ...jogador }) => jogador)
    }));
    await saveData('jogos', payload);
    console.info(`Estatlético: ${payload.length} jogo(s) legado(s) tiveram referências por ID preenchidas.`);
};

// --- ENTRY POINT ---
window.addEventListener('DOMContentLoaded', async () => {
    // Initialize theme UI
    const savedTheme = localStorage.getItem('estatletico_theme') || 'light';
    updateThemeUI(savedTheme);

    console.log('Estatlético: Inicializando aplicativo...');
    const loader = document.getElementById('global-loader');
    
    // Safety Timeout: Forçar a remoção do loader após 7 segundos caso algo trave
    const safetyTimer = setTimeout(() => {
        if (loader && loader.style.display !== 'none') {
            console.warn('Estatlético: Timeout de segurança atingido. Forçando entrada.');
            loader.style.display = 'none';
        }
    }, 20000);

    // Definição de handleRouting ANTES de ser usada pelo cache
    const handleRouting = () => {
        const hash = window.location.hash.replace('#', '');
        const parts = hash.split('/');
        const page = parts[0];
        const tab  = parts[1];
        const validPages = ['dashboard','cadastros','jogos','elenco','jogadores-page','artilheiros','cartoes','adversarios','tecnicos','arbitragem','equipe-arbitragem','estatisticas','comparativo','novo-jogo', 'curiosidades', 'configuracoes', 'publico-renda'];
        const validTabs  = ['adversarios','estadios','competicoes','arbitros','jogadores'];
        
        if (page && validPages.includes(page)) {
            showSection(page, true);
            if (page === 'cadastros' && tab && validTabs.includes(tab)) {
                renderTab(tab);
            } else if (page === 'cadastros') {
                renderTab('adversarios');
            } else if (page === 'estatisticas' && tab) {
                switchStatsTab(tab);
            } else if (page === 'curiosidades') {
                renderCuriosidades();
            }
        } else {
            showSection('dashboard');
        }
    };

    const syncTools = window.EstatleticoSync;
    if (!syncTools) throw new Error('O módulo de sincronização incremental não foi carregado.');

    const fetchCoreTable = async (tableName, batchSize = 1000) => {
        let allData = [];
        let from = 0;
        let to = batchSize - 1;
        let finished = false;

        const fetchWithTimeout = (promise, ms = 10000) => {
            return Promise.race([
                promise,
                new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout da requisição de rede excedido')), ms))
            ]);
        };

        while (!finished) {
            try {
                const { data, error } = await fetchWithTimeout(
                    supabaseClient.from(tableName).select(syncTools.CORE_SELECTS[tableName]).order('id').range(from, to),
                    10000 // 10s timeout
                );

                if (error) {
                    console.error(`Erro ao buscar página ${from}-${to} da tabela ${tableName}:`, error);
                    throw error;
                }

                if (data && data.length > 0) {
                    allData = [...allData, ...data];
                    if (data.length < batchSize) {
                        finished = true;
                    } else {
                        from += batchSize;
                        to += batchSize;
                    }
                } else {
                    finished = true;
                }
            } catch (err) {
                console.error(`Falha fatal ao buscar tabela ${tableName}:`, err);
                return { data: null, error: err };
            }
        }
        return { data: allData, error: null };
    };

    setupAuthUI();
    try {
        console.log('Estatlético: Preparando autenticação...');
        if (!window.EstatleticoData) {
            throw new Error("O script do Supabase não foi carregado corretamente.");
        }

        supabaseClient = window.EstatleticoData.createClient(supabaseUrl, supabaseKey);
        window.EstatleticoVisits.init({ client: supabaseClient, source: window.EstatleticoData.source, getUser: () => state.auth.user });
        window.EstatleticoSettings.init({
            client: supabaseClient,
            source: window.EstatleticoData.source,
            getUser: () => state.auth.user,
            isAdmin,
            onUserUpdated: user => updateAuthSession({ ...state.auth.session, user })
        });
        const { data: authData, error: authError } = await supabaseClient.auth.getSession();
        if (authError) throw authError;

        updateAuthSession(authData?.session || null);
        supabaseClient.auth.onAuthStateChange((_event, session) => {
            updateAuthSession(session || null);
        });

        if (!authData?.session) {
            console.log('Estatlético: Aguardando login do usuário.');
            clearTimeout(safetyTimer);
            if (loader) loader.style.display = 'none';
            return;
        }
    } catch (authError) {
        console.error('Estatlético: Falha na autenticação:', authError);
        updateAuthSession(null);
        setAuthMessage(authError.message || 'Não foi possível preparar o login.', 'error');
        clearTimeout(safetyTimer);
        if (loader) loader.style.display = 'none';
        return;
    }

    let syncMetadata = { revision: 0, savedAt: 0 };
    let journalSyncPromise = null;
    let initialCoreLoad = false;
    let announcedRevision = 0;
    const tables = MUTABLE_TABLES;
    const batchSizes = { adversarios: 1000, estadios: 1000, competicoes: 1000, arbitros: 1000, jogadores: 1000, jogos: 200 };

    const persistCoreCache = async () => idbCache.set(window.EstatleticoData.cacheKey, {
        tables: Object.fromEntries(tables.map(table => [table, state[table]])),
        sync: { ...syncMetadata }
    });

    const fetchLatestRevision = async () => {
        if (window.EstatleticoData.source !== 'supabase') return 0;
        const { data, error } = await supabaseClient
            .from('estatletico_change_log')
            .select('revision')
            .order('revision', { ascending: false })
            .limit(1);
        if (error) throw error;
        return Number(data?.[0]?.revision) || 0;
    };

    const resolveJournalRow = async (tableName, id) => {
        const { data, error } = await supabaseClient
            .from(tableName)
            .select(syncTools.CORE_SELECTS[tableName])
            .eq('id', id)
            .limit(1);
        if (error) throw error;
        return data?.[0] || null;
    };

    const syncFromJournal = async (reason, revision = 0) => {
        if (window.EstatleticoData.source !== 'supabase') return;
        announcedRevision = Math.max(announcedRevision, Number(revision) || 0);
        if (initialCoreLoad || journalSyncPromise || !supabaseClient) return journalSyncPromise;
        journalSyncPromise = (async () => {
            let changed = false;
            try {
                while (true) {
                    const { data: revisions, error } = await supabaseClient
                        .from('estatletico_change_log')
                        .select('revision,table_name,row_id,operation')
                        .gt('revision', syncMetadata.revision)
                        .order('revision', { ascending: true })
                        .limit(500);
                    if (error) throw error;
                    if (!revisions?.length) break;

                    const current = Object.fromEntries(tables.map(table => [table, state[table] || []]));
                    const next = await syncTools.applyRevisionPage(current, syncMetadata.revision, revisions, resolveJournalRow);
                    revisions.forEach(({ table_name: table, row_id: id }) => invalidateMedia(table, id));
                    for (const table of tables) {
                        if (JSON.stringify(state[table]) !== JSON.stringify(next.state[table])) {
                            state[table] = attachMediaAccessors(table, next.state[table]);
                            markTableDataChanged(table);
                            renderChangedCadastroIfVisible(table);
                            changed = true;
                        }
                    }
                    syncMetadata = { revision: next.revision, savedAt: Date.now() };
                    if (revisions.length < 500) break;
                }
                if (changed) {
                    invalidateCache();
                    enrichJogos();
                    await persistCoreCache();
                    if (!state.isFormActive && !isCadastroFormOpen()) handleRouting();
                } else if (syncMetadata.revision) {
                    syncMetadata.savedAt = Date.now();
                    await persistCoreCache();
                }
            } catch (error) {
                console.warn(`Estatlético: não foi possível reconciliar o diário (${reason}).`, error);
            } finally {
                journalSyncPromise = null;
                const retry = announcedRevision > syncMetadata.revision;
                announcedRevision = 0;
                if (retry) void syncFromJournal('broadcast pendente');
            }
        })();
        return journalSyncPromise;
    };

    const startRealtimeSync = () => {
        if (window.EstatleticoData.source !== 'supabase') {
            let channel = supabaseClient.channel('estatletico-local-data');
            MUTABLE_TABLES.forEach(table => {
                channel = channel.on('local-change', { table }, async payload => {
                    const record = payload.new || payload.old;
                    if (!record?.id) return;
                    const index = state[table].findIndex(item => String(item.id) === String(record.id));
                    if (payload.eventType === 'DELETE') state[table] = state[table].filter(item => String(item.id) !== String(record.id));
                    else if (index >= 0) state[table][index] = attachMediaAccessors(table, [{ ...state[table][index], ...payload.new }])[0];
                    else state[table].push(attachMediaAccessors(table, [payload.new])[0]);
                    markTableDataChanged(table);
                    invalidateCache();
                    if (table === 'jogos') enrichJogos();
                    await saveTableSnapshotToCache(table);
                    renderChangedCadastroIfVisible(table);
                });
            });
            channel.subscribe();
            return;
        }
        if (!supabaseClient?.channel) return;
        supabaseClient.channel('estatletico:sync', { config: { private: true } })
            .on('broadcast', { event: 'change' }, ({ payload }) => syncFromJournal('broadcast', payload?.revision))
            .subscribe(status => {
                if (status === 'SUBSCRIBED') void syncFromJournal('reconexão');
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    console.warn('Estatlético: Broadcast indisponível; o diário será reconciliado no foco.');
                    void syncFromJournal(status);
                }
            });
    };

    // Cache Layer: aceita o formato antigo por uma última vez, mas só usa
    // incrementalmente entradas com cursor e prazo de retenção válidos.
    let cachedData = await idbCache.get(window.EstatleticoData.cacheKey);
    if (!cachedData && window.EstatleticoData.source === 'supabase') {
        const lsCache = localStorage.getItem('estatletico_cache');
        if (lsCache) {
            try {
                cachedData = JSON.parse(lsCache);
                await idbCache.set(window.EstatleticoData.cacheKey, cachedData);
                localStorage.removeItem('estatletico_cache');
            } catch(e) {}
        }
    }
    const cacheEnvelope = cachedData?.tables ? cachedData : { tables: cachedData, sync: null };
    const hasValidCache = Boolean(cacheEnvelope.tables && !syncTools.needsFullReload(cacheEnvelope.sync));
    if (hasValidCache) {
        Object.keys(cacheEnvelope.tables).forEach(table => {
            if (state[table]) state[table] = attachMediaAccessors(table, cacheEnvelope.tables[table]);
        });
        syncMetadata = cacheEnvelope.sync;
        handleRouting();
        applyPermissionUI();
        if (loader) loader.style.display = 'none';
    }

    window.addEventListener('focus', () => { void syncFromJournal('foco'); });
    startRealtimeSync();

    try {
        if (loader && !hasValidCache) loader.style.display = 'flex';
        if (!hasValidCache) {
            initialCoreLoad = true;
            // O cursor é obtido antes da carga. Qualquer alteração posterior
            // entra pelo diário quando as seis tabelas principais terminarem.
            syncMetadata = { revision: await fetchLatestRevision(), savedAt: Date.now() };
            const versions = Object.fromEntries(tables.map(table => [table, tableDataVersions[table]]));
            const results = await Promise.all(tables.map(table => fetchCoreTable(table, batchSizes[table]).then(result => ({ table, ...result }))));
            for (const { table, data, error } of results) {
                if (error) throw error;
                state[table] = attachMediaAccessors(table, tableDataVersions[table] !== versions[table]
                    ? mergeServerRowsWithLocalState(table, data || [])
                    : (data || []));
                markTableDataChanged(table);
            }
            state.arbitros = state.arbitros.map(arbitro => arbitro.federacao?.trim().length === 2
                ? { ...arbitro, federacao: 'Brasil' }
                : arbitro);
            enrichJogos();
            await persistCoreCache();
            initialCoreLoad = false;
            await syncFromJournal('carga principal');
            if (!isCadastroFormOpen()) handleRouting();
            applyPermissionUI();
        } else {
            await syncFromJournal('inicialização');
        }

    } catch (e) {
        initialCoreLoad = false;
        console.error('Estatlético: Falha na inicialização:', e);
    } finally {
        clearTimeout(safetyTimer);
        console.log('Estatlético: Inicialização principal concluída.');
        if(loader) loader.style.display = 'none';

        // Sidebar
        const hamburgerBtn = document.getElementById('hamburger-btn');
        const sidebar = document.querySelector('.sidebar');
        const sidebarOverlay = document.getElementById('sidebar-overlay');
        const sidebarCollapseBtn = document.getElementById('sidebar-collapse-btn');
        const sidebarCollapsedStorageKey = 'estatletico_sidebar_collapsed';

        const setSidebarCollapsed = (collapsed, persist = true) => {
            document.body.classList.toggle('sidebar-collapsed', collapsed);
            sidebarCollapseBtn?.setAttribute('aria-expanded', String(!collapsed));
            sidebarCollapseBtn?.setAttribute('aria-label', collapsed ? 'Expandir menu' : 'Recolher menu');
            sidebarCollapseBtn?.setAttribute('title', collapsed ? 'Expandir menu' : 'Recolher menu');

            if (persist) {
                try {
                    localStorage.setItem(sidebarCollapsedStorageKey, String(collapsed));
                } catch (_) {
                    // A preferência é apenas visual; o menu continua funcional sem armazenamento local.
                }
            }
        };

        try {
            setSidebarCollapsed(localStorage.getItem(sidebarCollapsedStorageKey) === 'true', false);
        } catch (_) {
            setSidebarCollapsed(false, false);
        }

        document.querySelectorAll('.nav-item').forEach(item => {
            const label = item.querySelector('span')?.textContent?.trim();
            if (label) item.setAttribute('title', label);
        });

        sidebarCollapseBtn?.addEventListener('click', () => {
            setSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
        });
        
        hamburgerBtn?.addEventListener('click', () => {
            sidebar?.classList.toggle('active');
            sidebarOverlay?.classList.toggle('active');
        });
        
        sidebarOverlay?.addEventListener('click', () => {
            sidebar?.classList.remove('active');
            sidebarOverlay?.classList.remove('active');
        });

        // Enriquece o lineup inicial (cache)
        enrichJogos();
        
        handleRouting();
        applyPermissionUI();
        window.addEventListener('hashchange', handleRouting);

        // Vincular Eventos para Filtros de Artilheiros
        ['art-filter-temporada', 'art-filter-jogador', 'art-filter-posicao', 'art-filter-adversario', 'art-filter-estadio', 'art-filter-campeonato', 'art-filter-tipo', 'art-filter-nacionalidade'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', () => renderCurrentArtTab());
        });

        // Vincular Eventos para Filtros de Cartões
        ['cart-filter-temporada', 'cart-filter-time', 'cart-filter-posicao'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', () => renderCartoes());
        });

    }
});

window.populateDashboardFilters = () => {
    const years = [...new Set(state.jogos.map(j => parseInt(j.temporada || j.data?.substring(0, 4))))].filter(Boolean).sort((a,b) => a - b);
    const deInput = document.getElementById('dash-filter-temp-de');
    const ateInput = document.getElementById('dash-filter-temp-ate');
    
    if (!deInput || !ateInput) return;
    
    // Define valores iniciais apenas se os campos estiverem vazios
    if (!deInput.value && years.length > 0) {
        deInput.value = years[0]; // O mais antigo
    }
    if (!ateInput.value && years.length > 0) {
        ateInput.value = years[years.length - 1]; // O mais recente
    }
};

window.toggleDashCurrentSeason = () => {
    const check = document.getElementById('dash-filtro-ano');
    if (check && check.checked) {
        const currentYear = new Date().getFullYear().toString();
        const de = document.getElementById('dash-filter-temp-de');
        const ate = document.getElementById('dash-filter-temp-ate');
        if (de && ate) {
            de.value = currentYear;
            ate.value = currentYear;
        }
    }
    renderDashboard();
};

// --- GLOBAL RESET FILTERS ---
window.clearJogosFilters = () => {
    ['filter-temporada', 'filter-campeonato', 'filter-rodada', 'filter-casa', 'filter-fora', 'filter-estadio', 'filter-arbitro', 'filter-assistente', 'filter-var', 'filter-publico-max'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    renderJogos();
};

window.clearArtilheirosFilters = () => {
    ['art-filter-temporada', 'art-filter-jogador', 'art-filter-posicao', 'art-filter-adversario', 'art-filter-estadio', 'art-filter-campeonato', 'art-filter-tipo', 'art-filter-nacionalidade'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    renderCurrentArtTab();
};

window.clearCartoesFilters = () => {
    ['cart-filter-temporada', 'cart-filter-time', 'cart-filter-posicao', 'cart-ref-filter-campeonato', 'cart-ref-filter-adversario', 'cart-ref-filter-arbitro', 'cart-ref-filter-jogador'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.value = ''; delete el.dataset.playerId; }
    });
    document.getElementById('cart-filter-time').value = 'Atlético';
    state.cardRefereeOpen = null;
    state.cardPlayerOpen = null;
    document.querySelectorAll('#cartoes-section .autocomplete-results').forEach(dropdown => dropdown.remove());
    renderCartoes();
};

window.clearArbitragemFilters = () => {
    ['arb-filter-temporada', 'arb-filter-campeonato', 'arb-filter-nacionalidade', 'arb-filter-ano-de', 'arb-filter-ano-ate'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['arb-filter-arbitro', 'arb-filter-adversario'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    renderArbitragem();
};

window.clearEquipeArbitragemFilters = () => {
    ['ea-filter-temporada', 'ea-filter-campeonato', 'ea-filter-nacionalidade', 'ea-filter-ano-de', 'ea-filter-ano-ate'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['ea-filter-arbitro', 'ea-filter-assistente', 'ea-filter-var', 'ea-filter-adversario'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    renderEquipeArbitragem();
};

window.clearEstatisticasGeraisFilters = () => {
    const mandante = document.getElementById('stc-filter-mandante');
    if (mandante) mandante.value = '';
    const estadio = document.getElementById('stc-filter-estadio');
    if (estadio) estadio.value = '';
    // Reset numeric/select inputs
    ['stc-filter-temporada-de', 'stc-filter-temporada-ate', 'stt-filter-temporada-de', 'stt-filter-temporada-ate', 'spf-filter-temporada-de', 'spf-filter-temporada-ate', 'spf-filter-rodada-de', 'spf-filter-rodada-ate'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    
    // Reset multi-filters state
    Object.keys(state.statsMultiFilters).forEach(key => {
        state.statsMultiFilters[key] = ['Todos'];
    });

    renderEstatisticas();
};

const injectClearButtons = () => {
    const config = [
        { sectionId: 'artilheiros-section', fn: 'clearArtilheirosFilters' },
        { sectionId: 'arbitragem-section', fn: 'clearArbitragemFilters' },
        { sectionId: 'equipe-arbitragem-section', fn: 'clearEquipeArbitragemFilters' },
        { sectionId: 'cartoes-section', fn: 'clearCartoesFilters' },
        { sectionId: 'estatisticas-section', fn: 'clearEstatisticasGeraisFilters' }
    ];

    config.forEach(c => {
        const section = document.getElementById(c.sectionId);
        if (!section) return;
        const filtersCard = section.querySelector('.filters-card');
        if (!filtersCard || filtersCard.querySelector('.btn-injected-reset')) return;

        const btnCont = document.createElement('div');
        btnCont.style.cssText = 'display: flex; justify-content: flex-end; margin-top: 1rem;';
        btnCont.innerHTML = `
            <button class="btn-secondary btn-injected-reset" onclick="window.${c.fn}()" style="padding: 0.6rem 1.2rem; display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem;">
                <i class="fas fa-eraser"></i> Limpar Filtros
            </button>
        `;
        filtersCard.appendChild(btnCont);
    });
};

// Hook into routing to ensure buttons are injected when sections are shown
const originalShowSection = window.showSection;
window.showSection = (id, skipHash) => {
    if (typeof originalShowSection === 'function') originalShowSection(id, skipHash);
    setTimeout(injectClearButtons, 50);
};

window.sortTable = sortTable;

