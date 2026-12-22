import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair, iconeCategoria, idIconeCategoria, ICONES_DISPONIVEIS, renderizarIcone } from "./utils.js";
import { garantirCategoriaEmprestimo } from "./emprestimos-core.js";

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// ---------------- ELEMENTOS ----------------

const abaSaida = document.getElementById("abaSaida");
const abaEntrada = document.getElementById("abaEntrada");

const formCategoria = document.getElementById("formCategoria");
const nomeInput = document.getElementById("nomeCategoria");
const campoNatureza = document.getElementById("campoNatureza");
const naturezaInput = document.getElementById("natureza");
const campoMetaVinculada = document.getElementById("campoMetaVinculada");
const metaVinculadaInput = document.getElementById("metaVinculada");
const dicaMeta = document.getElementById("dicaMeta");

const tituloForm = document.getElementById("tituloForm");
const tituloLista = document.getElementById("tituloLista");
const listaCategorias = document.getElementById("listaCategorias");

const seletorIcones = document.getElementById("seletorIcones");

const btnSalvarCategoria = document.getElementById("btnSalvarCategoria");
const btnCancelarEdicao = document.getElementById("btnCancelarEdicao");

let tipoAtivo = "saida";
let editandoIndex = null;
let iconeSelecionado = "outros";
let iconeEscolhidoManualmente = false;

// ---------------- DADOS ----------------

// Estrutura salva:
// { entrada: ["Salário", ...], saida: [{nome:"Alimentação", natureza:"Despesa"}, ...] }
function carregarCategorias() {

    let categorias = JSON.parse(localStorage.getItem("categorias"));

    // Conta recém-criada salva "categorias" como {} (objeto vazio, de
    // propósito). Antes só checávamos "=== null", então esse {} passava
    // direto e o código quebrava lá embaixo ao tentar ler categorias.saida.
    // Agora tratamos qualquer formato incompleto (null, {}, ou faltando
    // entrada/saida) como "ainda sem categorias" e preenchemos os padrões.
    const semDadosValidos =
        categorias === null ||
        !Array.isArray(categorias.entrada) ||
        !Array.isArray(categorias.saida);

    if (semDadosValidos) {

        categorias = {
            entrada: ["Salário", "Renda Extra", "Presente", "Outros"],
            saida: [
                { nome: "Alimentação", natureza: "Despesa" },
                { nome: "Mercado", natureza: "Despesa" },
                { nome: "Uber", natureza: "Despesa" },
                { nome: "Lazer", natureza: "Despesa" },
                { nome: "Futebol", natureza: "Despesa" },
                { nome: "Gympass", natureza: "Despesa" },
                { nome: "Streaming", natureza: "Despesa" },
                { nome: "Telefone", natureza: "Despesa" },
                { nome: "CNH", natureza: "Reserva" },
                { nome: "Reserva", natureza: "Reserva" },
                { nome: "Consórcio", natureza: "Despesa" },
                { nome: "Casa", natureza: "Despesa" },
                { nome: "Outros", natureza: "Despesa" },
                { nome: "Retirada da Reserva", natureza: "Resgate" }
            ]
        };

        localStorage.setItem("categorias", JSON.stringify(categorias));
    }

    const temRetirada = categorias.saida.some(c => c.natureza === "Resgate");

    if (!temRetirada) {
        categorias.saida.push({ nome: "Retirada da Reserva", natureza: "Resgate" });
        localStorage.setItem("categorias", JSON.stringify(categorias));
    }

    // Categoria de empréstimo: converte as antigas e garante uma padrão.
    if (garantirCategoriaEmprestimo(categorias)) {
        localStorage.setItem("categorias", JSON.stringify(categorias));
    }

    return categorias;
}

function carregarMetas() {
    return JSON.parse(localStorage.getItem("metas")) || [];
}

// ---------------- NATUREZA "META" ----------------
// Categoria com natureza Meta fica ligada a uma meta. Ao lançar uma
// saída nela (tela Adicionar), o valor vira um aporte na meta.

function popularMetasVinculaveis(metaIdSelecionada) {

    const metas = carregarMetas();

    metaVinculadaInput.innerHTML = '<option value="">Selecione a meta</option>';

    metas.forEach(meta => {
        const opcao = document.createElement("option");
        opcao.value = String(meta.id);
        opcao.textContent = `${meta.emoji || "🎯"} ${meta.nome}`;
        metaVinculadaInput.appendChild(opcao);
    });

    if (metaIdSelecionada != null) {
        metaVinculadaInput.value = String(metaIdSelecionada);
    }

    dicaMeta.textContent = metas.length === 0
        ? "Você ainda não tem nenhuma meta. Crie uma na tela Metas primeiro."
        : "Todo lançamento nessa categoria vira um aporte na meta escolhida.";
}

function atualizarCampoMeta() {

    const mostrar = tipoAtivo === "saida" && naturezaInput.value === "Meta";

    campoMetaVinculada.style.display = mostrar ? "flex" : "none";

    if (mostrar) {
        popularMetasVinculaveis(metaVinculadaInput.value || null);
    }
}

naturezaInput.addEventListener("change", atualizarCampoMeta);

function salvarCategorias(categorias) {
    localStorage.setItem("categorias", JSON.stringify(categorias));
}

// ---------------- SELETOR DE ÍCONES ----------------

function renderizarSeletorIcones() {

    seletorIcones.innerHTML = ICONES_DISPONIVEIS.map(icone => `
        <button type="button" class="opcao-icone" data-icone="${icone.id}" title="${icone.rotulo}">
            ${renderizarIcone(icone.id, 36)}
        </button>
    `).join("");

    seletorIcones.querySelectorAll(".opcao-icone").forEach(botao => {
        botao.addEventListener("click", () => {
            iconeEscolhidoManualmente = true;
            selecionarIcone(botao.dataset.icone);
        });
    });
}

function selecionarIcone(id) {

    iconeSelecionado = id;

    seletorIcones.querySelectorAll(".opcao-icone").forEach(botao => {
        botao.classList.toggle("selecionado", botao.dataset.icone === id);
    });
}

// Enquanto o usuário ainda não clicou em nenhum ícone manualmente, a
// sugestão acompanha o que ele vai digitando (mesma lógica automática
// por palavra-chave de antes).
nomeInput.addEventListener("input", () => {

    if (iconeEscolhidoManualmente) return;

    selecionarIcone(idIconeCategoria(nomeInput.value));
});

renderizarSeletorIcones();

// ---------------- ABAS ----------------

function trocarAba(tipo) {

    tipoAtivo = tipo;

    cancelarEdicao();

    abaSaida.classList.toggle("ativa", tipo === "saida");
    abaEntrada.classList.toggle("ativa", tipo === "entrada");

    campoNatureza.style.display = tipo === "saida" ? "flex" : "none";

    atualizarCampoMeta();

    tituloForm.textContent = tipo === "saida"
        ? "Nova categoria de saída"
        : "Nova categoria de entrada";

    tituloLista.textContent = tipo === "saida"
        ? "Categorias de saída"
        : "Categorias de entrada";

    nomeInput.placeholder = tipo === "saida"
        ? "Ex: Farmácia"
        : "Ex: Salário";

    renderizarCategorias();
}

abaSaida.addEventListener("click", () => trocarAba("saida"));
abaEntrada.addEventListener("click", () => trocarAba("entrada"));

// ---------------- RENDERIZAÇÃO ----------------

function tagPorNatureza(natureza) {

    const classes = {
        Despesa: "tag-despesa",
        Reserva: "tag-reserva",
        Investimento: "tag-investimento",
        Resgate: "tag-resgate",
        Meta: "tag-meta",
        "Empréstimo": "tag-emprestimo"
    };

    return `<span class="tag ${classes[natureza] || "tag-despesa"}">${natureza}</span>`;
}

function nomeMetaDaCategoria(item) {

    const meta = carregarMetas().find(m => String(m.id) === String(item.metaId));

    return meta ? `→ ${meta.nome}` : "→ (meta removida)";
}

function renderizarCategorias() {

    const categorias = carregarCategorias();

    listaCategorias.innerHTML = "";

    const lista = tipoAtivo === "saida" ? categorias.saida : categorias.entrada;

    if (lista.length === 0) {
        listaCategorias.innerHTML = `
            <div class="vazio">
                <h2>Nenhuma categoria cadastrada.</h2>
                <p>Adicione uma categoria acima.</p>
            </div>
        `;
        return;
    }

    lista.forEach((item, index) => {

        const nome = tipoAtivo === "saida" ? item.nome : item;

        const card = document.createElement("div");
        card.className = "categoria";

        card.innerHTML = `
            <div class="categoria-nome">
                <strong>${iconeCategoria(nome, categorias)} ${nome}</strong>
                ${tipoAtivo === "saida" ? tagPorNatureza(item.natureza) : `<span class="tag tag-entrada">Entrada</span>`}
                ${tipoAtivo === "saida" && item.natureza === "Meta" ? `<span class="meta-vinculada">${nomeMetaDaCategoria(item)}</span>` : ""}
            </div>
            <div class="categoria-acoes">
                <button class="categoria-editar" data-index="${index}" title="Editar categoria">
                    ✏️
                </button>
                <button class="categoria-excluir" data-index="${index}" title="Excluir categoria">
                    🗑️
                </button>
            </div>
        `;

        listaCategorias.appendChild(card);
    });

    document.querySelectorAll(".categoria-excluir").forEach(botao => {
        botao.addEventListener("click", () => {
            excluirCategoria(Number(botao.dataset.index));
        });
    });

    document.querySelectorAll(".categoria-editar").forEach(botao => {
        botao.addEventListener("click", () => {
            editarCategoria(Number(botao.dataset.index));
        });
    });
}

// ---------------- AÇÕES ----------------

function excluirCategoria(index) {

    if (!confirm("Deseja realmente excluir esta categoria?")) return;

    registrarDesfazer(localStorage, "Categoria excluída");

    const categorias = carregarCategorias();
    const lista = tipoAtivo === "saida" ? categorias.saida : categorias.entrada;
    const nome = tipoAtivo === "saida" ? lista[index]?.nome : lista[index];

    if (tipoAtivo === "saida") {
        categorias.saida.splice(index, 1);
    } else {
        categorias.entrada.splice(index, 1);
    }

    // Remove o ícone personalizado dessa categoria, se tinha um salvo.
    if (nome && categorias.iconesPersonalizados) {
        delete categorias.iconesPersonalizados[nome];
    }

    salvarCategorias(categorias);

    if (editandoIndex === index) {
        cancelarEdicao();
    }

    renderizarCategorias();
}

function editarCategoria(index) {

    const categorias = carregarCategorias();
    const lista = tipoAtivo === "saida" ? categorias.saida : categorias.entrada;
    const item = lista[index];

    if (!item) return;

    editandoIndex = index;

    const nome = tipoAtivo === "saida" ? item.nome : item;

    nomeInput.value = nome;

    if (tipoAtivo === "saida") {
        naturezaInput.value = item.natureza;
        popularMetasVinculaveis(item.metaId);
        atualizarCampoMeta();
    }

    iconeEscolhidoManualmente = true;
    selecionarIcone(idIconeCategoria(nome, categorias));

    tituloForm.textContent = tipoAtivo === "saida"
        ? "Editar categoria de saída"
        : "Editar categoria de entrada";

    btnSalvarCategoria.textContent = "💾 Salvar alterações";
    btnCancelarEdicao.classList.remove("oculto");

    nomeInput.focus();
}

function cancelarEdicao() {

    editandoIndex = null;

    formCategoria.reset();

    atualizarCampoMeta();

    iconeEscolhidoManualmente = false;
    selecionarIcone("outros");

    tituloForm.textContent = tipoAtivo === "saida"
        ? "Nova categoria de saída"
        : "Nova categoria de entrada";

    btnSalvarCategoria.textContent = "💾 Adicionar categoria";
    btnCancelarEdicao.classList.add("oculto");
}

btnCancelarEdicao.addEventListener("click", cancelarEdicao);

formCategoria.addEventListener("submit", (e) => {

    e.preventDefault();

    const nome = nomeInput.value.trim();

    if (!nome) {
        alert("Digite o nome da categoria.");
        return;
    }

    const categorias = carregarCategorias();

    if (!categorias.iconesPersonalizados) {
        categorias.iconesPersonalizados = {};
    }

    const nomeAntigo = editandoIndex !== null
        ? (tipoAtivo === "saida" ? categorias.saida[editandoIndex]?.nome : categorias.entrada[editandoIndex])
        : null;

    if (tipoAtivo === "saida") {

        const ehMeta = naturezaInput.value === "Meta";

        if (ehMeta && !metaVinculadaInput.value) {
            alert("Escolha a meta que essa categoria vai alimentar.");
            return;
        }

        const novaCategoria = { nome, natureza: naturezaInput.value };

        if (ehMeta) {
            const meta = carregarMetas().find(m => String(m.id) === metaVinculadaInput.value);
            novaCategoria.metaId = meta ? meta.id : Number(metaVinculadaInput.value);
        }

        const jaExiste = categorias.saida.some(
            (c, i) => c.nome.toLowerCase() === nome.toLowerCase() && i !== editandoIndex
        );

        if (jaExiste) {
            alert("Já existe uma categoria de saída com esse nome.");
            return;
        }

        if (editandoIndex !== null) {
            categorias.saida[editandoIndex] = novaCategoria;
        } else {
            categorias.saida.push(novaCategoria);
        }

    } else {

        const jaExiste = categorias.entrada.some(
            (c, i) => c.toLowerCase() === nome.toLowerCase() && i !== editandoIndex
        );

        if (jaExiste) {
            alert("Já existe uma categoria de entrada com esse nome.");
            return;
        }

        if (editandoIndex !== null) {
            categorias.entrada[editandoIndex] = nome;
        } else {
            categorias.entrada.push(nome);
        }
    }

    // Se o nome mudou durante uma edição, move o ícone salvo pra chave nova.
    if (nomeAntigo && nomeAntigo !== nome) {
        delete categorias.iconesPersonalizados[nomeAntigo];
    }

    categorias.iconesPersonalizados[nome] = iconeSelecionado;

    salvarCategorias(categorias);

    cancelarEdicao();

    renderizarCategorias();
});

// ---------------- INICIALIZAÇÃO ----------------

trocarAba("saida");
