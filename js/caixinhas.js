import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { destacarItemDaUrl } from "./destaque.js";
import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair } from "./utils.js";

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// Caixinha = dinheiro separado. Fica guardada junto com as metas (chave
// "metas", com tipo "caixinha"), então guardar/retirar funcionam igual:
//  - Guardar: sai da conta escolhida (some do saldo) e vai para a caixinha;
//  - Retirar: volta para a conta escolhida;
//  - O valor da caixinha entra no patrimônio, nunca no saldo.

const TIPO = "caixinha";

const formCaixinha = document.getElementById("formCaixinha");
const emojiInput = document.getElementById("emojiCaixinha");
const nomeInput = document.getElementById("nomeCaixinha");
const listaCaixinhas = document.getElementById("listaCaixinhas");
const btnSalvar = document.getElementById("btnSalvarCaixinha");
const btnCancelar = document.getElementById("btnCancelarEdicaoCaixinha");
const tituloForm = document.getElementById("tituloFormCaixinha");
const totalPagina = document.getElementById("totalCaixinhasPagina");

let editandoId = null;

// ---------------- DADOS ----------------

function carregarTodasMetas() {
    return JSON.parse(localStorage.getItem("metas")) || [];
}

function salvarMetas(metas) {
    return localStorage.setItem("metas", JSON.stringify(metas));
}

function carregarBancos() {
    return JSON.parse(localStorage.getItem("bancos")) || [];
}

function escapar(texto) {
    return String(texto).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
}

function hoje() {
    return new Date().toLocaleDateString("en-CA");
}

// ---------------- RENDERIZAÇÃO ----------------

function renderizar() {

    const caixinhas = carregarTodasMetas().filter(m => m.tipo === TIPO);

    const opcoesBancos = carregarBancos()
        .map(b => `<option value="${escapar(b.nome)}">${b.emoji || ""} ${escapar(b.nome)}</option>`)
        .join("");

    listaCaixinhas.innerHTML = "";

    const total = caixinhas.reduce((soma, c) => soma + (Number(c.valorAtual) || 0), 0);

    totalPagina.innerHTML = caixinhas.length > 0
        ? `Total separado: <strong>${moeda(total)}</strong>`
        : "";

    if (caixinhas.length === 0) {
        listaCaixinhas.innerHTML = `
            <div class="vazio">
                <h2>Nenhuma caixinha ainda.</h2>
                <p>Crie uma acima para separar um dinheiro sem misturar com o saldo.</p>
            </div>
        `;
        return;
    }

    caixinhas.forEach(caixinha => {

        const card = document.createElement("div");
        card.className = "meta";
        card.dataset.caixinhaId = caixinha.id;

        card.innerHTML = `
            <div class="meta-topo">
                <div class="meta-titulo">
                    <span class="meta-titulo-icone">${caixinha.emoji || "📦"}</span>
                    <span>${escapar(caixinha.nome)}</span>
                </div>
                <div class="meta-acoes">
                    <button class="caixinha-editar" data-id="${caixinha.id}" title="Editar caixinha">✏️</button>
                    <button class="caixinha-excluir" data-id="${caixinha.id}" title="Excluir caixinha">🗑️</button>
                </div>
            </div>

            <div class="caixinha-valor">${moeda(Number(caixinha.valorAtual) || 0)}</div>

            <div class="caixinha-acao">
                <select class="selectBancoCaixinha" data-id="${caixinha.id}">
                    <option value="">Qual conta?</option>
                    ${opcoesBancos}
                </select>
                <input type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="Valor" class="inputValorCaixinha" data-id="${caixinha.id}">
                <div class="caixinha-botoes">
                    <button type="button" class="btnGuardar" data-id="${caixinha.id}">➕ Guardar</button>
                    <button type="button" class="btnRetirar" data-id="${caixinha.id}">➖ Retirar</button>
                </div>
            </div>
        `;

        listaCaixinhas.appendChild(card);
    });

    listaCaixinhas.querySelectorAll(".caixinha-editar").forEach(b =>
        b.addEventListener("click", () => iniciarEdicao(Number(b.dataset.id))));

    listaCaixinhas.querySelectorAll(".caixinha-excluir").forEach(b =>
        b.addEventListener("click", () => excluir(Number(b.dataset.id))));

    listaCaixinhas.querySelectorAll(".btnGuardar").forEach(b =>
        b.addEventListener("click", () => movimentar(Number(b.dataset.id), "guardar")));

    listaCaixinhas.querySelectorAll(".btnRetirar").forEach(b =>
        b.addEventListener("click", () => movimentar(Number(b.dataset.id), "retirar")));
}

// ---------------- GUARDAR / RETIRAR ----------------

async function movimentar(id, acao) {

    const campoBanco = document.querySelector(`.selectBancoCaixinha[data-id="${id}"]`);
    const campoValor = document.querySelector(`.inputValorCaixinha[data-id="${id}"]`);
    const valor = Math.round(Number(campoValor.value) * 100) / 100;

    if (!campoBanco.value) {
        alert(acao === "guardar"
            ? "Escolha de qual conta o dinheiro vai sair."
            : "Escolha em qual conta o dinheiro vai entrar.");
        return;
    }

    if (!valor || valor <= 0) {
        alert("Digite um valor válido.");
        return;
    }

    const metas = carregarTodasMetas();
    const caixinha = metas.find(m => m.id === id && m.tipo === TIPO);

    if (!caixinha) return;

    if (acao === "retirar" && valor > Number(caixinha.valorAtual) + 0.001) {
        alert(`Saldo insuficiente na caixinha "${caixinha.nome}". Ela tem ${moeda(Number(caixinha.valorAtual) || 0)}.`);
        return;
    }

    const sentido = acao === "guardar" ? 1 : -1;

    caixinha.valorAtual = Math.round((Number(caixinha.valorAtual) + sentido * valor) * 100) / 100;

    const movimentacoes = JSON.parse(localStorage.getItem("movimentacoes")) || [];

    if (acao === "guardar") {

        // Sai da conta (some do saldo) e vai para a caixinha.
        movimentacoes.push({
            id: Date.now(),
            tipo: "Saída",
            natureza: "Meta",
            metaId: caixinha.id,
            banco: campoBanco.value,
            categoria: `Caixinha: ${caixinha.nome}`,
            valor,
            data: hoje(),
            descricao: `Guardado na caixinha ${caixinha.nome}`
        });

    } else {

        // Volta para a conta; não é receita (só muda de lugar).
        movimentacoes.push({
            id: Date.now(),
            tipo: "Entrada",
            natureza: "Transferência",
            metaId: caixinha.id,
            banco: campoBanco.value,
            categoria: `Retirada da caixinha: ${caixinha.nome}`,
            valor,
            data: hoje(),
            descricao: `Retirada da caixinha ${caixinha.nome}`
        });
    }

    await localStorage.setItem("movimentacoes", JSON.stringify(movimentacoes));
    await salvarMetas(metas);

    renderizar();
}

// ---------------- CRIAR / EDITAR / EXCLUIR ----------------

function iniciarEdicao(id) {

    const caixinha = carregarTodasMetas().find(m => m.id === id && m.tipo === TIPO);
    if (!caixinha) return;

    editandoId = id;

    emojiInput.value = caixinha.emoji || "📦";
    nomeInput.value = caixinha.nome;

    tituloForm.textContent = "Editar caixinha";
    btnSalvar.textContent = "💾 Salvar alterações";
    btnCancelar.style.display = "block";

    formCaixinha.scrollIntoView({ behavior: "smooth" });
}

function cancelarEdicao() {

    editandoId = null;

    formCaixinha.reset();

    tituloForm.textContent = "Nova caixinha";
    btnSalvar.textContent = "💾 Criar caixinha";
    btnCancelar.style.display = "none";
}

btnCancelar.addEventListener("click", cancelarEdicao);

function excluir(id) {

    const caixinha = carregarTodasMetas().find(m => m.id === id && m.tipo === TIPO);
    if (!caixinha) return;

    const aviso = Number(caixinha.valorAtual) > 0
        ? `Esta caixinha ainda tem ${moeda(Number(caixinha.valorAtual))}. Se excluir, esse valor some do seu patrimônio. Retire o valor para uma conta antes, se quiser mantê-lo.\n\nExcluir mesmo assim?`
        : "Deseja realmente excluir esta caixinha?";

    if (!confirm(aviso)) return;

    registrarDesfazer(localStorage, "Caixinha excluída");

    salvarMetas(carregarTodasMetas().filter(m => m.id !== id));

    if (editandoId === id) cancelarEdicao();

    renderizar();
}

formCaixinha.addEventListener("submit", async (e) => {

    e.preventDefault();

    const nome = nomeInput.value.trim();

    if (!nome) {
        alert("Digite o nome da caixinha.");
        return;
    }

    const metas = carregarTodasMetas();

    if (editandoId !== null) {

        const caixinha = metas.find(m => m.id === editandoId && m.tipo === TIPO);

        if (caixinha) {
            caixinha.nome = nome;
            caixinha.emoji = emojiInput.value;
        }

    } else {

        metas.push({
            id: Date.now(),
            tipo: TIPO,
            emoji: emojiInput.value,
            nome,
            valorObjetivo: 0,
            valorAtual: 0
        });
    }

    await salvarMetas(metas);

    cancelarEdicao();
    renderizar();
});

// ---------------- INICIALIZAÇÃO ----------------

renderizar();

// Veio do Dashboard (caixinhas.html?caixinha=ID): rola até a caixinha e destaca.
destacarItemDaUrl("caixinha", "data-caixinha-id");
