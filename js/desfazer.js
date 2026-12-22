// "Desfazer" para exclusões. Antes de apagar algo, a tela chama
// registrarDesfazer(): guarda uma cópia dos dados e mostra um aviso com o
// botão Desfazer por alguns segundos. Se a página recarregar ou mudar logo
// depois de apagar, o aviso reaparece na página seguinte (retomarDesfazer).
// A cópia fica só no navegador (sessionStorage), nunca vai para o Firestore.

const CHAVE = "financas_desfazer";
const DURACAO_MS = 12000;

const CHAVES_DADOS = [
    "movimentacoes", "lembretes", "metas", "categorias", "bancos",
    "orcamentos", "limitesGastoMensais", "metaGastoMensal"
];

let temporizador = null;

function lerPendente() {
    try {
        const bruto = window.sessionStorage.getItem(CHAVE);
        if (!bruto) return null;
        const item = JSON.parse(bruto);
        if (!item || !item.dados || Date.now() - item.em >= DURACAO_MS) {
            window.sessionStorage.removeItem(CHAVE);
            return null;
        }
        return item;
    } catch (erro) {
        return null;
    }
}

function injetarEstilo() {

    if (document.getElementById("estiloDesfazer")) return;

    const estilo = document.createElement("style");
    estilo.id = "estiloDesfazer";
    estilo.textContent = `
        .desfazer-aviso{
            position:fixed;left:50%;transform:translateX(-50%);
            bottom:calc(20px + env(safe-area-inset-bottom, 0px));
            z-index:2147483000;
            display:flex;align-items:center;gap:14px;
            max-width:min(92vw,440px);
            padding:12px 14px 12px 18px;border-radius:14px;
            background:#1f2937;color:#fff;font-size:14px;line-height:1.35;
            box-shadow:0 8px 24px rgba(0,0,0,.35);
        }
        .desfazer-aviso span{flex:1}
        .desfazer-aviso button{
            border:0;border-radius:10px;padding:9px 14px;
            background:#3acb82;color:#0b2a1a;font-weight:700;font-size:14px;cursor:pointer;
        }
        .desfazer-aviso button:disabled{opacity:.6}
    `;
    document.head.appendChild(estilo);
}

function removerAviso() {
    clearTimeout(temporizador);
    const aviso = document.getElementById("avisoDesfazer");
    if (aviso) aviso.remove();
}

function mostrar(armazenamento) {

    const item = lerPendente();

    removerAviso();

    if (!item) return;

    injetarEstilo();

    const aviso = document.createElement("div");
    aviso.id = "avisoDesfazer";
    aviso.className = "desfazer-aviso";
    aviso.setAttribute("role", "status");

    const texto = document.createElement("span");
    texto.textContent = item.descricao;

    const botao = document.createElement("button");
    botao.type = "button";
    botao.textContent = "Desfazer";

    botao.addEventListener("click", async () => {

        botao.disabled = true;
        texto.textContent = "Restaurando...";

        try {
            const pendente = lerPendente() || item;

            for (const chave of Object.keys(pendente.dados)) {
                if (armazenamento.getItem(chave) !== pendente.dados[chave]) {
                    await armazenamento.setItem(chave, pendente.dados[chave]);
                }
            }

            window.sessionStorage.removeItem(CHAVE);
            window.location.reload();

        } catch (erro) {
            texto.textContent = "Não foi possível desfazer.";
        }
    });

    aviso.append(texto, botao);
    document.body.appendChild(aviso);

    temporizador = setTimeout(() => {
        try { window.sessionStorage.removeItem(CHAVE); } catch (erro) { /* sem armazenamento */ }
        removerAviso();
    }, Math.max(1000, DURACAO_MS - (Date.now() - item.em)));
}

// Chame ANTES de apagar/alterar. "armazenamento" é o localStorage da tela.
export function registrarDesfazer(armazenamento, descricao) {

    try {
        const dados = {};

        CHAVES_DADOS.forEach(chave => {
            const valor = armazenamento.getItem(chave);
            if (valor !== null) dados[chave] = valor;
        });

        window.sessionStorage.setItem(CHAVE, JSON.stringify({ descricao, em: Date.now(), dados }));

    } catch (erro) {
        return;   // sem como guardar a cópia: o app segue normal, só sem o desfazer
    }

    mostrar(armazenamento);
}

// Chame quando a página abre: se acabou de apagar algo, mostra o aviso de novo.
export function retomarDesfazer(armazenamento) {
    mostrar(armazenamento);
}
