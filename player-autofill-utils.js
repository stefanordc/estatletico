const normalizePlayerLookupName = value => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

const selectMostRecentPlayer = players => [...players].sort((a, b) => {
    const seasonA = Number(a.temporada) || 0;
    const seasonB = Number(b.temporada) || 0;
    if (seasonA !== seasonB) return seasonB - seasonA;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
})[0];

// O placeholder cinza é gravado/retornado quando não há foto carregada.
// Ele nunca deve ser tratado como se fosse a foto do jogador.
const isUsablePlayerPhoto = photo => {
    const value = String(photo || '').trim();
    return Boolean(value) && !value.includes('via.placeholder.com');
};

// Cadastros do mesmo jogador (uma linha por temporada) onde a foto pode estar,
// começando pelo escolhido e seguindo da temporada mais recente para a mais antiga.
// Homônimos com data de nascimento diferente ficam de fora.
const getPlayerPhotoCandidates = (player, players = []) => {
    if (!player) return [];
    const name = normalizePlayerLookupName(player.nome_completo);
    const siblings = players.filter(other => {
        if (!other || String(other.id) === String(player.id)) return false;
        if (player.id_jogador && other.id_jogador && String(player.id_jogador) === String(other.id_jogador)) return true;
        return Boolean(name)
            && normalizePlayerLookupName(other.nome_completo) === name
            && (!player.nascimento || !other.nascimento || player.nascimento === other.nascimento);
    });
    siblings.sort((a, b) => (Number(b.temporada) || 0) - (Number(a.temporada) || 0));
    return [player, ...siblings];
};

const getPlayerAutofillValues = player => player ? ({
    nome_guerra: player.nome_guerra || '',
    posicao: player.posicao || '',
    nacionalidade: player.nacionalidade || '',
    nascimento: player.nascimento || '',
    foto: isUsablePlayerPhoto(player.foto) ? player.foto : ''
}) : null;

const shouldApplyAutofillValue = ({ candidate, currentValue = '', dirty = false, autoFilled = false }) =>
    Boolean(candidate) && !dirty && (!currentValue || autoFilled);

const getGamePlayerGlobalId = reference => {
    const id = reference?.idJogador ?? reference?.id_jogador;
    return id === undefined || id === null || id === '' ? null : String(id);
};

if (typeof module !== 'undefined') {
    module.exports = { normalizePlayerLookupName, selectMostRecentPlayer, getPlayerAutofillValues, isUsablePlayerPhoto, getPlayerPhotoCandidates, shouldApplyAutofillValue, getGamePlayerGlobalId };
}
