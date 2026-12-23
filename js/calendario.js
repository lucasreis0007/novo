import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { destacarItemDaUrl } from "./destaque.js";
import { valorDoLembreteNaOcorrencia } from "./notificacoes-core.js";
import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair, iconeCategoria, iconeMovimentacao, ocorrenciaMensalValida, primeiraOcorrenciaMensal } from "./utils.js";
import { ehParcelado, tituloComParcela, rotuloParcela } from "./parcelas-core.js";
import {
    acharEmprestimo,
    categoriaDaDevolucao,
    idsParaExcluir,
    sincronizarLembretesEmprestimo,
    ehMovEmprestimoNeutro,
    ehPerdaEmprestimo,
    ehDividaPerdoada,
    NATUREZA_EMPRESTIMO,
    NATUREZA_DEVOLUCAO,
    NATUREZA_PERDAO
} from "./emprestimos-core.js";

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// Carregado uma vez só pra resolver os ícones personalizados das categorias.
let categoriasSalvas = JSON.parse(localStorage.getItem("categorias")) || {};

// Metas (pra mostrar o ícone escolhido nos lançamentos de meta).
const metasParaIcone = JSON.parse(localStorage.getItem("metas")) || [];

// ---------------- ELEMENTOS ----------------

const tituloMes = document.getElementById("tituloMes");
const botaoHoje = document.getElementById("botaoHoje");
const mesAnterior = document.getElementById("mesAnterior");
const mesProximo = document.getElementById("mesProximo");

const gradeCalendario = document.getElementById("gradeCalendario");

const totalEntradasMes = document.getElementById("totalEntradasMes");
const totalSaidasMes = document.getElementById("totalSaidasMes");

const tituloDiaSelecionado = document.getElementById("tituloDiaSelecionado");
const listaDia = document.getElementById("listaDia");
const btnAdicionarDia = document.getElementById("btnAdicionarDia");

const btnAdicionarLembrete = document.getElementById("btnAdicionarLembrete");
const painelLembrete = document.getElementById("painelLembrete");
const listaLembretesDia = document.getElementById("listaLembretesDia");

const lembreteTitulo = document.getElementById("lembreteTitulo");
const lembreteValor = document.getElementById("lembreteValor");
const campoEscopoValorLembrete = document.getElementById("campoEscopoValorLembrete");
const lembreteEscopoValor = document.getElementById("lembreteEscopoValor");
const lembreteRecorrente = document.getElementById("lembreteRecorrente");
const lembreteObservacao = document.getElementById("lembreteObservacao");
const lembreteInicio = document.getElementById("lembreteInicio");
const campoLembreteInicio = document.getElementById("campoLembreteInicio");
const rotuloLembreteInicio = document.getElementById("rotuloLembreteInicio");
const dicaInicioLembrete = document.getElementById("dicaInicioLembrete");
const lembreteFim = document.getElementById("lembreteFim");
const campoLembreteFim = document.getElementById("campoLembreteFim");
const btnSalvarLembrete = document.getElementById("btnSalvarLembrete");
const btnCancelarLembrete = document.getElementById("btnCancelarLembrete");

const lembreteBanco = document.getElementById("lembreteBanco");
const lembreteCategoria = document.getElementById("lembreteCategoria");
const campoLembreteBanco = document.getElementById("campoLembreteBanco");
const campoLembreteCategoria = document.getElementById("campoLembreteCategoria");
const dicaLembrete = document.getElementById("dicaLembrete");
const lembreteTipo = document.getElementById("lembreteTipo");
const campoLembreteTipo = document.getElementById("campoLembreteTipo");
const rotuloLembreteBanco = document.getElementById("rotuloLembreteBanco");
const rotuloLembreteCategoria = document.getElementById("rotuloLembreteCategoria");

// ---------------- DADOS ----------------

let movimentacoes = JSON.parse(localStorage.getItem("movimentacoes")) || [];
let lembretes = JSON.parse(localStorage.getItem("lembretes")) || [];

const NOMES_MESES = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

// ---------------- DATAS (sem fuso horário, sempre local) ----------------

function formatarISO(data) {

    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");

    return `${ano}-${mes}-${dia}`;
}

function paraDataLocal(dataISO) {

    const [ano, mes, dia] = dataISO.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
}

const hoje = new Date();
const hojeISO = formatarISO(hoje);

let referencia = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
let diaSelecionadoISO = hojeISO;

// ---------------- FORMATAÇÃO ----------------

function formatarMoeda(valor) {
    return moeda(valor);
}

// Acha a meta ligada a um lançamento: pelo id e, se não achar, pelo nome
// escrito na categoria (ex.: "Retirada da meta: CNH").
function acharMetaDoLancamento(mov, metas) {

    let meta = mov.metaId != null
        ? metas.find(m => String(m.id) === String(mov.metaId))
        : null;

    if (!meta) {
        const partes = /^(?:Retirada da meta|Retirada da caixinha|Meta|Caixinha|Rendimento da meta): (.+)$/.exec(mov.categoria || "");

        if (partes) {
            meta = metas.find(m => m.nome === partes[1]);
        }
    }

    return meta || null;
}

// Retirada devolve o valor à meta; aporte e rendimento tiram o valor da
// meta. Devolve um resumo pra avisar a pessoa (ou null se o lançamento
// não tem meta ligada).
async function devolverValorParaMeta(mov) {

    if (!mov || !["Transferência", "Meta", "RendimentoMeta"].includes(mov.natureza)) return null;

    const metas = JSON.parse(localStorage.getItem("metas")) || [];
    const meta = acharMetaDoLancamento(mov, metas);

    if (!meta) return null;

    const sentido = ["Meta", "RendimentoMeta"].includes(mov.natureza) ? -1 : 1;

    meta.valorAtual = Math.round((Number(meta.valorAtual) + sentido * Number(mov.valor)) * 100) / 100;

    await localStorage.setItem("metas", JSON.stringify(metas));

    return { nome: meta.nome, valor: Number(mov.valor), sentido, valorAtual: meta.valorAtual };
}

function avisoMetaAtualizada(resultado, mov) {

    if (!resultado) {

        const pareceMeta = mov && (
            mov.metaId != null ||
            /^(Retirada da meta|Retirada da caixinha|Meta|Caixinha|Rendimento da meta): /.test(mov.categoria || "")
        );

        if (pareceMeta) {
            alert("Esse lançamento era de uma meta, mas não encontrei a meta para devolver o valor. Acerte o valor em Metas (✏️).");
        }

        return;
    }

    const texto = resultado.sentido === 1
        ? `${formatarMoeda(resultado.valor)} devolvido(s) à meta "${resultado.nome}".`
        : `${formatarMoeda(resultado.valor)} retirado(s) da meta "${resultado.nome}".`;

    alert(`${texto}\nAgora ela tem ${formatarMoeda(resultado.valorAtual)}.`);
}

// Classifica a movimentação do mesmo jeito que o Histórico, pra manter
// os rótulos e cores consistentes em todo o app.
function classificarMovimentacao(mov) {

    const ehCaixinha = /^(Retirada da caixinha|Caixinha): /.test(mov.categoria || "");

    if (mov.natureza === "Transferência" && mov.metaId) {
        return ehCaixinha
            ? { classe: "entrada", sinal: "📦", texto: "Retirada da caixinha" }
            : { classe: "entrada", sinal: "🎯", texto: "Retirada da meta" };
    }

    if (mov.natureza === "Transferência") {

        return mov.tipo === "Entrada"
            ? { classe: "entrada", sinal: "⬇️", texto: "Transferência recebida" }
            : { classe: "despesa", sinal: "⬆️", texto: "Transferência enviada" };
    }

    if (mov.natureza === "RendimentoMeta") {
        return { classe: "reserva", sinal: "🌱", texto: "Rendimento da meta" };
    }

    if (mov.natureza === "Meta") {
        return ehCaixinha
            ? { classe: "reserva", sinal: "📦", texto: "Guardado na caixinha" }
            : { classe: "reserva", sinal: "🎯", texto: "Aporte na meta" };
    }

    if (mov.natureza === NATUREZA_EMPRESTIMO) {
        return {
            classe: mov.tipo === "Entrada" ? "entrada" : "despesa",
            sinal: "🤝",
            texto: mov.tipo === "Entrada" ? "Empréstimo recebido" : "Empréstimo concedido"
        };
    }

    if (mov.natureza === NATUREZA_DEVOLUCAO) {
        return {
            classe: mov.tipo === "Entrada" ? "entrada" : "despesa",
            sinal: "💵",
            texto: mov.tipo === "Entrada" ? "Devolução recebida" : "Pagamento de empréstimo"
        };
    }

    if (ehDividaPerdoada(mov)) {
        return { classe: "despesa", sinal: "🙏", texto: "Dívida perdoada" };
    }

    if (mov.natureza === NATUREZA_PERDAO) {
        return { classe: "despesa", sinal: "🙏", texto: "Empréstimo perdoado (perda)" };
    }

    if (mov.natureza === "Resgate") {
        return { classe: "entrada", sinal: "🏧", texto: "Retirada da Reserva" };
    }

    if (mov.tipo === "Entrada") {
        return { classe: "entrada", sinal: "+", texto: "Entrada" };
    }

    if (mov.natureza === "Despesa") {
        return { classe: "despesa", sinal: "-", texto: "Despesa" };
    }

    if (mov.natureza === "Reserva") {
        return { classe: "reserva", sinal: "🏦", texto: "Reserva" };
    }

    if (mov.natureza === "Rendimento") {
        return { classe: "reserva", sinal: "🌱", texto: "Rendimento da Reserva" };
    }

    return { classe: "investimento", sinal: "📈", texto: "Investimento" };
}

function movimentacoesDoDia(dataISO) {
    return movimentacoes.filter(mov => mov.data === dataISO);
}

// ---------------- LEMBRETES ----------------
// Um lembrete é diferente de uma movimentação: ele não mexe no saldo,
// é só um aviso de "nesse dia eu preciso pagar tal coisa". Pode ser
// mensal (repete todo mês no mesmo dia, tipo aluguel) ou único (só
// naquela data específica).

function diasNoMesDe(ano, mesIndex) {
    return new Date(ano, mesIndex + 1, 0).getDate();
}

// Se o lembrete é mensal no dia 31 e o mês só tem 30 dias (ou é
// fevereiro), ele "escorrega" pro último dia do mês, igual boleto.
function diaEfetivoLembrete(lembrete, ano, mesIndex) {
    return Math.min(lembrete.diaDoMes, diasNoMesDe(ano, mesIndex));
}

// Chave usada pra saber se ESSA ocorrência específica já foi paga.
// Lembrete mensal: uma chave por mês ("2026-08"). Lembrete único: a
// própria data, já que só existe uma ocorrência.
function chaveOcorrencia(lembrete, dataISO) {

    if (!lembrete.recorrente) return lembrete.data;

    const [ano, mes] = dataISO.split("-");
    return `${ano}-${mes}`;
}

// Valor efetivo da ocorrência: valor específico do mês > reajuste mais recente > valor base.
// Regra única, compartilhada com o Dashboard e com os avisos agendados (notificacoes-core.js).
function valorDaOcorrencia(lembrete, dataISO) {
    return valorDoLembreteNaOcorrencia(lembrete, dataISO);
}

function lembretesDoDia(dataISO) {

    const dataLocal = paraDataLocal(dataISO);
    const ano = dataLocal.getFullYear();
    const mesIndex = dataLocal.getMonth();
    const dia = dataLocal.getDate();

    return lembretes.filter(lembrete => {

        if (lembrete.recorrente) {
            return diaEfetivoLembrete(lembrete, ano, mesIndex) === dia &&
                ocorrenciaMensalValida(lembrete, dataISO);
        }

        return lembrete.data === dataISO;
    });
}

function lembreteEstaPago(lembrete, dataISO) {

    if (!lembrete.pagamentos) return false;

    return !!lembrete.pagamentos[chaveOcorrencia(lembrete, dataISO)];
}

async function salvarLembretes() {
    await localStorage.setItem("lembretes", JSON.stringify(lembretes));
}

async function salvarMovimentacoes() {
    await localStorage.setItem("movimentacoes", JSON.stringify(movimentacoes));
}

// ---------------- PAGAMENTO AUTOMÁTICO ----------------
// Marcar um lembrete como pago cria sozinho o lançamento na conta:
//  - conta minha (pagar): Saída na conta e categoria do lembrete;
//  - empréstimo (receber): Entrada na conta de onde o dinheiro saiu.
// O id do lançamento fica guardado em lembrete.pagamentos[chave], pra
// "Desfazer" conseguir apagar exatamente o que foi criado.

function ehLembreteReceber(lembrete) {
    return lembrete.tipoLembrete === "receber";
}

function carregarBancos() {
    return JSON.parse(localStorage.getItem("bancos")) || [];
}

function categoriasDeSaida() {

    // Rele a lista persistida ao abrir o formulário: evita usar a cópia
    // antiga carregada quando o calendário foi aberto antes de editar categorias.
    categoriasSalvas = JSON.parse(localStorage.getItem("categorias")) || {};

    const saida = Array.isArray(categoriasSalvas.saida) ? categoriasSalvas.saida : [];

    // Lembretes de pagamento aceitam despesas, reservas e categorias Meta
    // vinculadas a objetivos. Excluímos apenas categorias que representam
    // entrada/retirada, que não devem ser escolhidas como conta a pagar.
    return saida.filter(c => {
        const natureza = String(c?.natureza || "Despesa")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .trim().toLowerCase();
        return natureza !== "resgate" && natureza !== "emprestimo";
    });
}

function naturezaDaCategoria(nome) {

    const achada = (categoriasSalvas.saida || []).find(c => c.nome === nome);

    return achada ? achada.natureza : "Despesa";
}

function popularSelectBanco(select, valorAtual) {

    select.innerHTML = '<option value="">Selecione</option>';

    carregarBancos().forEach(item => {
        const opcao = document.createElement("option");
        opcao.value = item.nome;
        opcao.textContent = `${item.emoji || ""} ${item.nome}`.trim();
        select.appendChild(opcao);
    });

    select.value = valorAtual || "";
}

function categoriasDeEntrada() {

    categoriasSalvas = JSON.parse(localStorage.getItem("categorias")) || {};

    const entrada = Array.isArray(categoriasSalvas.entrada) ? categoriasSalvas.entrada : [];

    return entrada
        .map(c => (typeof c === "string" ? c : c && c.nome))
        .filter(Boolean);
}

function popularSelectCategoria(select, valorAtual, receber = false) {

    select.innerHTML = '<option value="">Selecione</option>';

    const nomes = receber
        ? categoriasDeEntrada()
        : categoriasDeSaida().map(item => item.nome);

    // categoria que já estava no lembrete continua aparecendo, mesmo se foi renomeada
    if (valorAtual && !nomes.includes(valorAtual)) nomes.push(valorAtual);

    nomes.forEach(nome => {
        const opcao = document.createElement("option");
        opcao.value = nome;
        opcao.textContent = nome;
        select.appendChild(opcao);
    });

    select.value = valorAtual || "";
}

// Lembrete de empréstimo (tem tela própria): não escolhe tipo, conta nem categoria.
function ehLembreteDeEmprestimo(lembrete) {
    return lembrete.emprestimoId != null || lembrete.movimentacaoId != null;
}

// Troca os textos do formulário entre "pagar" (despesa) e "receber" (entrada)
// e refaz a lista de categorias do tipo escolhido.
function aplicarTipoLembrete() {

    const receber = lembreteTipo.value === "receber";

    rotuloLembreteBanco.textContent = receber
        ? "Conta (onde entra quando receber)"
        : "Conta (de onde sai quando pagar)";

    rotuloLembreteCategoria.textContent = receber ? "Categoria da entrada" : "Categoria";

    dicaLembrete.textContent = receber
        ? "💡 Ao marcar como recebido, o valor é lançado sozinho como entrada nessa conta e categoria."
        : "💡 Ao marcar como pago, o valor é lançado sozinho nessa conta e categoria.";

    lembreteTitulo.placeholder = receber ? "Ex: Receber salário" : "Ex: Pagar aluguel";

    popularSelectCategoria(lembreteCategoria, lembreteCategoria.value, receber);
}

lembreteTipo.addEventListener("change", () => {
    // categorias de despesa e de entrada são listas diferentes: não leva a escolha de uma pra outra
    lembreteCategoria.value = "";
    aplicarTipoLembrete();
});

// Pergunta só o que ficou faltando (valor, conta e/ou categoria) —
// acontece com lembretes criados antes dessa função existir.
function pedirDadosPagamento({ titulo, receber, valor, banco, categoria, editarValor = false, bancoPadrao = "" }) {

    return new Promise(resolve => {

        const precisaValor = editarValor || !(Number(valor) > 0);
        const precisaBanco = !banco;
        const precisaCategoria = !receber && !categoria;

        const fundo = document.createElement("div");
        fundo.className = "modalPagamentoFundo";

        fundo.innerHTML = `
            <div class="modalPagamento">
                <h3>${receber ? "Receber" : "Pagar"}: ${titulo}</h3>
                <p>${editarValor ? "Pode pagar só uma parte: o que sobrar continua em aberto." : "Preencha o que falta para lançar na sua conta."}</p>

                ${precisaValor ? `
                    <div class="campoLembrete">
                        <label>Valor</label>
                        <input type="number" id="pagValor" step="0.01" min="0.01" placeholder="0,00" value="${editarValor ? Number(valor) : ""}">
                    </div>` : ""}

                ${precisaBanco ? `
                    <div class="campoLembrete">
                        <label>${receber ? "Conta que vai receber" : "Conta de onde sai"}</label>
                        <select id="pagBanco"></select>
                    </div>` : ""}

                ${precisaCategoria ? `
                    <div class="campoLembrete">
                        <label>Categoria</label>
                        <select id="pagCategoria"></select>
                    </div>` : ""}

                <div class="acoesLembrete">
                    <button type="button" class="btnSalvarLembrete" id="pagConfirmar">Confirmar</button>
                    <button type="button" class="btnCancelarLembrete" id="pagCancelar">Cancelar</button>
                </div>
            </div>
        `;

        document.body.appendChild(fundo);

        const selBanco = fundo.querySelector("#pagBanco");
        const selCategoria = fundo.querySelector("#pagCategoria");
        const inputValor = fundo.querySelector("#pagValor");

        if (selBanco) popularSelectBanco(selBanco, bancoPadrao);
        if (selCategoria) popularSelectCategoria(selCategoria, "");

        const fechar = resultado => {
            fundo.remove();
            resolve(resultado);
        };

        fundo.querySelector("#pagCancelar").addEventListener("click", () => fechar(null));

        fundo.querySelector("#pagConfirmar").addEventListener("click", () => {

            const novoValor = inputValor ? Number(inputValor.value) : Number(valor);
            const novoBanco = selBanco ? selBanco.value : banco;
            const novaCategoria = selCategoria ? selCategoria.value : categoria;

            if (!(novoValor > 0)) { alert("Digite o valor."); return; }
            if (!novoBanco) { alert("Escolha a conta."); return; }
            if (!receber && !novaCategoria) { alert("Escolha a categoria."); return; }

            fechar({ valor: novoValor, banco: novoBanco, categoria: novaCategoria });
        });
    });
}

// Lembrete de empréstimo: registra uma devolução (total ou parcial) no
// empréstimo, e o lembrete se atualiza sozinho com o que ainda falta.
async function registrarDevolucaoPeloLembrete(lembrete) {

    const emprestimo = acharEmprestimo(movimentacoes, lembrete.emprestimoId);

    if (!emprestimo || emprestimo.saldo <= 0) {
        lembretes = sincronizarLembretesEmprestimo(movimentacoes, lembretes);
        await salvarLembretes();
        return;
    }

    const receber = emprestimo.direcao === "dado";

    const resposta = await pedirDadosPagamento({
        titulo: lembrete.titulo,
        receber,
        valor: emprestimo.saldo,
        banco: "",
        categoria: "Empréstimo",
        editarValor: true,
        bancoPadrao: emprestimo.banco
    });

    if (!resposta) return;

    if (resposta.valor > emprestimo.saldo + 0.004) {
        alert(`O valor é maior que o que falta (${formatarMoeda(emprestimo.saldo)}).`);
        return;
    }

    movimentacoes.push({
        id: Date.now(),
        tipo: receber ? "Entrada" : "Saída",
        natureza: NATUREZA_DEVOLUCAO,
        emprestimoId: emprestimo.id,
        banco: resposta.banco,
        categoria: categoriaDaDevolucao(emprestimo.direcao, emprestimo.pessoa),
        valor: resposta.valor,
        data: hojeISO,
        descricao: lembrete.titulo
    });

    await salvarMovimentacoes();

    lembretes = sincronizarLembretesEmprestimo(movimentacoes, lembretes);
    await salvarLembretes();
}

async function marcarComoPago(lembrete, dataISO) {

    if (lembrete.emprestimoId != null) {
        await registrarDevolucaoPeloLembrete(lembrete);
        return;
    }

    lembrete.pagamentos = lembrete.pagamentos || {};

    const chave = chaveOcorrencia(lembrete, dataISO);

    // ---- Desfazer: apaga o lançamento que foi criado automaticamente ----
    if (lembrete.pagamentos[chave]) {

        const idMov = lembrete.pagamentos[chave];

        const movCriada = movimentacoes.find(mov =>
            String(mov.id) === String(idMov) ||
            (mov.lembreteId === lembrete.id && mov.lembreteChave === chave)
        );

        if (movCriada) {

            const confirmar = confirm(
                `Desfazer? O lançamento de ${formatarMoeda(movCriada.valor)} será removido da conta ${movCriada.banco}.`
            );

            if (!confirmar) return;

            // Se o lembrete alimentou uma meta, desfaz também o valor guardado nela.
            if (movCriada.natureza === "Meta") {
                const resultadoMeta = await devolverValorParaMeta(movCriada);
                if (!resultadoMeta) {
                    avisoMetaAtualizada(null, movCriada);
                    return;
                }
            }

            movimentacoes = movimentacoes.filter(mov => mov.id !== movCriada.id);
            await salvarMovimentacoes();
        }

        delete lembrete.pagamentos[chave];
        await salvarLembretes();
        return;
    }

    // ---- Pagar / receber: cria o lançamento ----
    const receber = ehLembreteReceber(lembrete);

    let valor = Number(valorDaOcorrencia(lembrete, dataISO)) || 0;
    let banco = lembrete.banco || "";
    let categoria = lembrete.categoria || "";

    // Empréstimo: o dinheiro volta pra conta de onde saiu e na categoria
    // do empréstimo original.
    if (receber) {

        const movOrigem = movimentacoes.find(
            mov => String(mov.id) === String(lembrete.movimentacaoId)
        );

        banco = banco || (movOrigem ? movOrigem.banco : "");
        categoria = (movOrigem && movOrigem.categoria) || categoria || (ehLembreteDeEmprestimo(lembrete) ? "Empréstimo" : "Outros");
    }

    if (banco && !carregarBancos().some(b => b.nome === banco)) {
        banco = "";
    }

    if (!(valor > 0) || !banco || (!receber && !categoria)) {

        const resposta = await pedirDadosPagamento({
            titulo: lembrete.titulo, receber, valor, banco, categoria
        });

        if (!resposta) return;

        valor = resposta.valor;
        banco = resposta.banco;

        if (!receber) categoria = resposta.categoria;
    }

    const natureza = receber ? "Entrada" : naturezaDaCategoria(categoria);
    const categoriaMeta = natureza === "Meta"
        ? (categoriasSalvas.saida || []).find(c => c.nome === categoria && c.natureza === "Meta")
        : null;
    const metas = JSON.parse(localStorage.getItem("metas")) || [];
    const metaVinculada = categoriaMeta
        ? metas.find(m => String(m.id) === String(categoriaMeta.metaId))
        : null;

    if (natureza === "Meta" && !metaVinculada) {
        alert(`A categoria "${categoria}" não está vinculada a uma meta válida. Corrija a categoria em Categorias antes de pagar este lembrete.`);
        return;
    }

    const novaMov = {
        id: Date.now(),
        tipo: receber ? "Entrada" : "Saída",
        natureza,
        ...(metaVinculada ? { metaId: metaVinculada.id } : {}),
        banco,
        categoria,
        valor,
        data: dataISO,
        descricao: tituloComParcela(lembrete, dataISO),
        lembreteId: lembrete.id,
        lembreteChave: chave
    };

    if (metaVinculada) {
        metaVinculada.valorAtual = Math.round((Number(metaVinculada.valorAtual) + valor) * 100) / 100;
        await localStorage.setItem("metas", JSON.stringify(metas));
    }

    movimentacoes.push(novaMov);
    await salvarMovimentacoes();

    lembrete.pagamentos[chave] = novaMov.id;
    await salvarLembretes();
}

// ---------------- GRADE DO CALENDÁRIO ----------------

function renderizarCalendario() {

    const ano = referencia.getFullYear();
    const mes = referencia.getMonth();

    tituloMes.textContent = `${NOMES_MESES[mes]} ${ano}`;

    const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    const diasMesAnterior = new Date(ano, mes, 0).getDate();

    const totalCelulas = Math.ceil((primeiroDiaSemana + diasNoMes) / 7) * 7;

    gradeCalendario.innerHTML = "";

    for (let i = 0; i < totalCelulas; i++) {

        let dia;
        let mesOffset = 0;
        let anoCelula = ano;
        let mesCelula = mes;

        if (i < primeiroDiaSemana) {
            dia = diasMesAnterior - (primeiroDiaSemana - 1 - i);
            mesOffset = -1;
        } else if (i >= primeiroDiaSemana + diasNoMes) {
            dia = i - (primeiroDiaSemana + diasNoMes) + 1;
            mesOffset = 1;
        } else {
            dia = i - primeiroDiaSemana + 1;
        }

        if (mesOffset === -1) {
            mesCelula = mes - 1;
            if (mesCelula < 0) { mesCelula = 11; anoCelula = ano - 1; }
        } else if (mesOffset === 1) {
            mesCelula = mes + 1;
            if (mesCelula > 11) { mesCelula = 0; anoCelula = ano + 1; }
        }

        const dataCelula = new Date(anoCelula, mesCelula, dia);
        const dataISO = formatarISO(dataCelula);

        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "dia-cel";
        botao.dataset.data = dataISO;
        botao.dataset.offset = String(mesOffset);

        if (mesOffset !== 0) botao.classList.add("outro-mes");
        if (dataISO === hojeISO) botao.classList.add("dia-hoje");
        if (dataISO === diaSelecionadoISO) botao.classList.add("dia-selecionado");

        const movsDoDia = movimentacoesDoDia(dataISO);
        const tiposPresentes = [...new Set(movsDoDia.map(mov => mov.tipo))];

        const pontosHtml = tiposPresentes.map(tipo => {
            const classePonto =
                tipo === "Entrada" ? "entrada" :
                tipo === "Rendimento" ? "rendimento" : "despesa";
            return `<span class="ponto ${classePonto}"></span>`;
        }).join("");

        const lembretesCelula = lembretesDoDia(dataISO);
        const temLembretePendente = lembretesCelula.some(lembrete => !lembreteEstaPago(lembrete, dataISO));

        let badgeLembreteHtml = "";
        if (lembretesCelula.length > 0) {
            badgeLembreteHtml = `<span class="badge-lembrete">${temLembretePendente ? "🔔" : "✅"}</span>`;
        }

        botao.innerHTML = `
            ${badgeLembreteHtml}
            <span class="numero-dia">${dia}</span>
            <span class="pontos">${pontosHtml}</span>
        `;

        botao.addEventListener("click", () => selecionarDia(dataISO, mesOffset));

        gradeCalendario.appendChild(botao);
    }
}

// ---------------- RESUMO DO MÊS ----------------

function calcularResumoMes() {

    const ano = referencia.getFullYear();
    const mes = String(referencia.getMonth() + 1).padStart(2, "0");
    const prefixo = `${ano}-${mes}`;

    let entradas = 0;
    let saidas = 0;

    movimentacoes
        .filter(mov => (mov.data || "").startsWith(prefixo))
        .forEach(mov => {

            // Retirada de meta só muda o dinheiro de lugar, não é receita.
            if (mov.metaId) return;

            // Empréstimo e devolução também só mudam o dinheiro de lugar;
            // o perdão é perda e conta como saída.
            if (ehMovEmprestimoNeutro(mov)) return;

            if (ehPerdaEmprestimo(mov)) {
                saidas += Number(mov.valor);
                return;
            }

            if (mov.tipo === "Entrada" || mov.natureza === "Resgate") {
                entradas += Number(mov.valor);
            } else if (mov.tipo === "Saída") {
                saidas += Number(mov.valor);
            }
        });

    totalEntradasMes.textContent = formatarMoeda(entradas);
    totalSaidasMes.textContent = formatarMoeda(saidas);
}

// ---------------- DIA SELECIONADO ----------------

function renderizarDia() {

    const dataLocal = paraDataLocal(diaSelecionadoISO);

    const textoData = dataLocal.toLocaleDateString("pt-BR", {
        weekday: "long",
        day: "numeric",
        month: "long"
    });

    tituloDiaSelecionado.textContent =
        diaSelecionadoISO === hojeISO ? `Hoje, ${textoData}` : textoData;

    const movsDoDia = movimentacoesDoDia(diaSelecionadoISO)
        .sort((a, b) => b.id - a.id);

    listaDia.innerHTML = "";

    if (movsDoDia.length === 0) {

        listaDia.innerHTML = `
            <div class="vazioDia">
                Nenhuma movimentação agendada para esse dia.
            </div>
        `;

        return;
    }

    movsDoDia.forEach(mov => {

        const { classe, sinal, texto } = classificarMovimentacao(mov);

        const card = document.createElement("div");
        card.className = "movimentacaoDia";

        card.innerHTML = `
            <div class="info">
                <h3>${iconeMovimentacao(mov, categoriasSalvas, metasParaIcone)} ${mov.categoria}</h3>
                <p>${mov.descricao || "Sem descrição"}</p>
                <p>${mov.banco || "Direto na reserva"} · ${texto}</p>
            </div>
            <div class="valor ${classe}">
                ${sinal} ${formatarMoeda(mov.valor)}
            </div>
            <div class="acoesMovDia">
                <button class="btnEditarDia" data-id="${mov.id}" title="Editar">✏️</button>
                <button class="btnExcluirDia" data-id="${mov.id}" title="Excluir">🗑️</button>
            </div>
        `;

        listaDia.appendChild(card);
    });

    listaDia.querySelectorAll(".btnEditarDia").forEach(btn => {
        btn.addEventListener("click", () => {
            window.location.href = `adicionar.html?id=${btn.dataset.id}&origem=calendario&data=${diaSelecionadoISO}`;
        });
    });

    listaDia.querySelectorAll(".btnExcluirDia").forEach(btn => {
        btn.addEventListener("click", async () => {

            const confirmar = confirm("Tem certeza que deseja excluir essa movimentação?");
            if (!confirmar) return;

            const id = Number(btn.dataset.id);

            // Excluir uma retirada de meta devolve o valor para a meta.
            const movExcluida = movimentacoes.find(mov => mov.id === id);

            // Excluir um empréstimo leva junto as devoluções e perdões dele.
            const idsExcluir = idsParaExcluir(movExcluida, movimentacoes).map(String);

            if (idsExcluir.length > 1) {

                const ligados = idsExcluir.length - 1;

                if (!confirm(`Esse empréstimo tem ${ligados} devolução(ões)/perdão registrado(s). Eles também serão excluídos. Continuar?`)) return;
            }

            registrarDesfazer(localStorage, "Lançamento excluído");

            const resultadoMeta = await devolverValorParaMeta(movExcluida);

            movimentacoes = movimentacoes.filter(mov => !idsExcluir.includes(String(mov.id)));

            await localStorage.setItem("movimentacoes", JSON.stringify(movimentacoes));

            // apaga o lembrete de empréstimo ligado a esse lançamento
            const qtdLembretes = lembretes.length;
            lembretes = lembretes.filter(l => String(l.movimentacaoId) !== String(id));

            // se o lançamento foi criado ao marcar um lembrete como pago,
            // o lembrete volta a ficar pendente
            let lembretesMudaram = lembretes.length !== qtdLembretes;

            if (movExcluida && movExcluida.lembreteId != null) {

                const origem = lembretes.find(l => l.id === movExcluida.lembreteId);

                if (origem && origem.pagamentos && origem.pagamentos[movExcluida.lembreteChave]) {
                    delete origem.pagamentos[movExcluida.lembreteChave];
                    lembretesMudaram = true;
                }
            }

            // empréstimo: o lembrete acompanha o saldo em aberto
            const lembretesFinais = sincronizarLembretesEmprestimo(movimentacoes, lembretes);

            if (lembretesMudaram || JSON.stringify(lembretesFinais) !== JSON.stringify(lembretes)) {
                lembretes = lembretesFinais;
                await salvarLembretes();
            }

            atualizarTudo();

            avisoMetaAtualizada(resultadoMeta, movExcluida);
        });
    });
}

// ---------------- LEMBRETES DO DIA ----------------

let lembreteEditandoId = null;

// valor do campo "Começa em" quando o painel abriu (pra saber se a pessoa mexeu)
let inicioLembreteOriginal = "";

function formatarDataBrLembrete(dataISO) {
    const [ano, mes, dia] = dataISO.split("-");
    return `${dia}/${mes}/${ano}`;
}

// O campo de data aparece nos dois tipos, pra ficar claro QUANDO o lembrete vale:
//  - mensal: "Primeiro vencimento" (meses antes dele nunca aparecem)
//  - único: "Data do lembrete"
function atualizarCampoInicioLembrete() {

    const recorrente = lembreteRecorrente.checked;

    campoLembreteInicio.style.display = "";
    campoLembreteFim.style.display = recorrente ? "" : "none";
    rotuloLembreteInicio.textContent = recorrente ? "Primeiro vencimento" : "Data do lembrete";

    const escolhida = lembreteInicio.value;

    if (!escolhida) {
        dicaInicioLembrete.textContent = "";
        return;
    }

    const dia = paraDataLocal(escolhida).getDate();

    dicaInicioLembrete.textContent = recorrente
        ? `Vence todo dia ${dia}, a partir de ${formatarDataBrLembrete(escolhida)}. Meses antes disso não aparecem.`
        : `Aparece só em ${formatarDataBrLembrete(escolhida)}.`;
}

lembreteRecorrente.addEventListener("change", atualizarCampoInicioLembrete);
lembreteInicio.addEventListener("input", atualizarCampoInicioLembrete);
lembreteInicio.addEventListener("change", atualizarCampoInicioLembrete);

// Data da ocorrência seguinte (mês que vem) de um lembrete mensal
function ocorrenciaDoMesSeguinte(lembrete, dataISO) {

    const base = paraDataLocal(dataISO);
    const alvo = new Date(base.getFullYear(), base.getMonth() + 1, 1);
    const dia = diaEfetivoLembrete(lembrete, alvo.getFullYear(), alvo.getMonth());

    return formatarISO(new Date(alvo.getFullYear(), alvo.getMonth(), dia));
}

function abrirPainelLembrete() {
    painelLembrete.classList.remove("oculto");

    if (lembreteEditandoId === null) {
        lembreteTipo.value = "pagar";
        campoLembreteTipo.style.display = "";
        popularSelectBanco(lembreteBanco, "");
        popularSelectCategoria(lembreteCategoria, "");
        aplicarTipoLembrete();
        campoLembreteBanco.style.display = "";
        campoLembreteCategoria.style.display = "";
        dicaLembrete.style.display = "";

        // lembrete novo: começa no dia que está selecionado no calendário
        inicioLembreteOriginal = diaSelecionadoISO;
        lembreteInicio.value = diaSelecionadoISO;
    }

    atualizarCampoInicioLembrete();

    btnAdicionarLembrete.classList.add("ativo");
    lembreteTitulo.focus();
}

function fecharPainelLembrete() {
    painelLembrete.classList.add("oculto");
    btnAdicionarLembrete.classList.remove("ativo");
    lembreteEditandoId = null;
    lembreteTitulo.value = "";
    lembreteValor.value = "";
    campoEscopoValorLembrete.style.display = "none";
    lembreteEscopoValor.value = "mes";
    lembreteObservacao.value = "";
    lembreteRecorrente.checked = true;
    lembreteInicio.value = "";
    lembreteFim.value = "";
    inicioLembreteOriginal = "";
    lembreteBanco.value = "";
    lembreteCategoria.value = "";
    lembreteTipo.value = "pagar";
    campoLembreteTipo.style.display = "";
    aplicarTipoLembrete();
    btnSalvarLembrete.textContent = "💾 Salvar lembrete";
}

function abrirEdicaoLembrete(lembrete) {

    lembreteEditandoId = lembrete.id;

    lembreteTitulo.value = lembrete.titulo;
    lembreteValor.value = lembrete.recorrente
        ? valorDaOcorrencia(lembrete, diaSelecionadoISO)
        : (lembrete.valor || "");
    campoEscopoValorLembrete.style.display = lembrete.recorrente ? "" : "none";
    lembreteEscopoValor.value = "mes";
    lembreteObservacao.value = lembrete.observacao || "";
    lembreteRecorrente.checked = lembrete.recorrente;

    btnSalvarLembrete.textContent = "💾 Salvar alterações";

    abrirPainelLembrete();

    // "Começa em": primeira ocorrência do lembrete mensal (ou a data do lembrete único)
    inicioLembreteOriginal = lembrete.recorrente
        ? primeiraOcorrenciaMensal(lembrete)
        : (lembrete.data || diaSelecionadoISO);

    lembreteInicio.value = inicioLembreteOriginal;
    lembreteFim.value = lembrete.recorrente ? (lembrete.dataFim || "") : "";
    atualizarCampoInicioLembrete();

    // Empréstimo (receber) usa a conta do empréstimo original, então não
    // pede conta/categoria. Conta minha (pagar) mostra os dois campos.
    // Empréstimo usa a conta do empréstimo original, então não pede tipo, conta
    // nem categoria. Lembrete comum (pagar ou receber) mostra os campos.
    const deEmprestimo = ehLembreteReceber(lembrete) && ehLembreteDeEmprestimo(lembrete);

    campoLembreteTipo.style.display = ehLembreteDeEmprestimo(lembrete) ? "none" : "";
    campoLembreteBanco.style.display = deEmprestimo ? "none" : "";
    campoLembreteCategoria.style.display = deEmprestimo ? "none" : "";
    dicaLembrete.style.display = deEmprestimo ? "none" : "";

    if (!deEmprestimo) {
        lembreteTipo.value = ehLembreteReceber(lembrete) ? "receber" : "pagar";
        popularSelectBanco(lembreteBanco, lembrete.banco);
        popularSelectCategoria(lembreteCategoria, lembrete.categoria, ehLembreteReceber(lembrete));
        aplicarTipoLembrete();
        lembreteCategoria.value = lembrete.categoria || "";
    }
}

// O botão "Começar só no próximo mês" aparece só no PRIMEIRO vencimento de um
// lembrete mensal quando ele já passou e não foi pago (conta "atrasada" que
// na verdade nem deveria existir, ex.: lembrete feito para 15/11 que apareceu
// em 15/10).
// "Ignorar este mês": o lembrete mensal não aparece nem avisa só nesse mês
// (ex.: férias, pagamento adiantado, parcela que não vai existir).
function podeIgnorarMes(lembrete, pago) {

    if (!lembrete.recorrente || pago) return false;
    if (ehParcelado(lembrete)) return false;
    if (lembrete.emprestimoId != null) return false;

    return true;
}

// Lembretes mensais que caem neste dia mas estão com o mês ignorado
// (ficam visíveis, esmaecidos, para dar para voltar atrás).
function lembretesIgnoradosDoDia(dataISO) {

    const dataLocal = paraDataLocal(dataISO);
    const ano = dataLocal.getFullYear();
    const mesIndex = dataLocal.getMonth();
    const dia = dataLocal.getDate();
    const mes = dataISO.slice(0, 7);

    return lembretes.filter(lembrete =>
        lembrete.recorrente &&
        lembrete.ignorados && lembrete.ignorados[mes] &&
        diaEfetivoLembrete(lembrete, ano, mesIndex) === dia
    );
}

function podePularPrimeiroMes(lembrete, pago) {

    if (!lembrete.recorrente || pago) return false;
    if (ehParcelado(lembrete)) return false;
    if (diaSelecionadoISO >= hojeISO) return false;

    return diaSelecionadoISO === primeiraOcorrenciaMensal(lembrete);
}

function renderizarLembretesDia() {

    const lembretesHoje = lembretesDoDia(diaSelecionadoISO);
    const ignoradosHoje = lembretesIgnoradosDoDia(diaSelecionadoISO);

    listaLembretesDia.innerHTML = "";

    if (lembretesHoje.length === 0 && ignoradosHoje.length === 0) return;

    lembretesHoje.forEach(lembrete => {

        const pago = lembreteEstaPago(lembrete, diaSelecionadoISO);

        const card = document.createElement("div");
        card.className = `cardLembrete${pago ? " pago" : ""}`;
        card.dataset.lembreteId = lembrete.id;

        card.innerHTML = `
            <div class="infoLembrete">
                <h3 class="titulo-com-icone">${lembrete.categoria ? iconeCategoria(lembrete.categoria, categoriasSalvas, 24) : ""}<span>${tituloComParcela(lembrete, diaSelecionadoISO)}</span></h3>
                ${valorDaOcorrencia(lembrete, diaSelecionadoISO) ? `<p>${formatarMoeda(valorDaOcorrencia(lembrete, diaSelecionadoISO))}</p>` : ""}
                <p>${ehParcelado(lembrete)
                    ? `Compra parcelada · última parcela em ${formatarDataBrLembrete(lembrete.dataFim)}`
                    : lembrete.recorrente
                        ? (lembrete.dataFim ? `Repete todo mês até ${formatarDataBrLembrete(lembrete.dataFim)}` : "Repete todo mês")
                        : "Lembrete único"}</p>
                ${lembrete.observacao ? `<p>${lembrete.observacao}</p>` : ""}
                <span class="selo ${pago ? "pago" : "pendente"}">${lembrete.tipoLembrete === "receber" ? (pago ? "Recebido" : "A receber") : (pago ? "Pago" : "Pendente")}</span>
            </div>
            <div class="acoesLembreteCard">
                <div class="linhaBotoes">
                    ${lembrete.emprestimoId != null ? "" : `
                    <button class="icone btnEditarLembrete" data-id="${lembrete.id}" title="Editar">✏️</button>
                    <button class="icone btnExcluirLembrete" data-id="${lembrete.id}" title="Excluir">🗑️</button>`}
                </div>
                <button class="btnPagarLembrete${pago ? " desfazer" : ""}" data-id="${lembrete.id}">
                    ${pago ? "Desfazer" : (lembrete.emprestimoId != null
                        ? (lembrete.tipoLembrete === "receber" ? "💵 Registrar recebimento" : "💸 Registrar pagamento")
                        : (lembrete.tipoLembrete === "receber" ? "✅ Marcar como recebido" : "✅ Marcar como pago"))}
                </button>
                ${podePularPrimeiroMes(lembrete, pago) ? `<button class="btnPularMes" data-id="${lembrete.id}">⏭️ Começar só no próximo mês</button>` : ""}
                ${podeIgnorarMes(lembrete, pago) ? `<button class="btnIgnorarMes" data-id="${lembrete.id}">🚫 Ignorar este mês</button>` : ""}
            </div>
        `;

        listaLembretesDia.appendChild(card);
    });

    ignoradosHoje.forEach(lembrete => {

        const card = document.createElement("div");
        card.className = "cardLembrete pago cardLembreteIgnorado";
        card.dataset.lembreteId = lembrete.id;

        card.innerHTML = `
            <div class="infoLembrete">
                <h3 class="titulo-com-icone">${lembrete.categoria ? iconeCategoria(lembrete.categoria, categoriasSalvas, 24) : ""}<span>${lembrete.titulo}</span></h3>
                <p>Ignorado neste mês: não aparece nos avisos nem nas contas a pagar.</p>
            </div>
            <div class="acoesLembreteCard">
                <button class="btnVoltarMes" data-id="${lembrete.id}">↩️ Voltar a mostrar</button>
            </div>
        `;

        listaLembretesDia.appendChild(card);
    });

    listaLembretesDia.querySelectorAll(".btnIgnorarMes").forEach(btn => {
        btn.addEventListener("click", async () => {

            const lembrete = lembretes.find(l => l.id === Number(btn.dataset.id));
            if (!lembrete) return;

            const mes = diaSelecionadoISO.slice(0, 7);

            const confirmar = confirm(
                `Ignorar "${lembrete.titulo}" em ${mes.split("-").reverse().join("/")}?\n\n` +
                "Neste mês ele não aparece como pendente nem avisa. Os outros meses continuam normais."
            );

            if (!confirmar) return;

            registrarDesfazer(localStorage, "Mês ignorado");

            lembrete.ignorados = { ...(lembrete.ignorados || {}), [mes]: true };

            await salvarLembretes();
            atualizarTudo();
        });
    });

    listaLembretesDia.querySelectorAll(".btnVoltarMes").forEach(btn => {
        btn.addEventListener("click", async () => {

            const lembrete = lembretes.find(l => l.id === Number(btn.dataset.id));
            if (!lembrete || !lembrete.ignorados) return;

            delete lembrete.ignorados[diaSelecionadoISO.slice(0, 7)];

            if (Object.keys(lembrete.ignorados).length === 0) delete lembrete.ignorados;

            await salvarLembretes();
            atualizarTudo();
        });
    });

    listaLembretesDia.querySelectorAll(".btnPagarLembrete").forEach(btn => {
        btn.addEventListener("click", async () => {

            const lembrete = lembretes.find(l => l.id === Number(btn.dataset.id));
            if (!lembrete) return;

            btn.disabled = true;

            await marcarComoPago(lembrete, diaSelecionadoISO);

            atualizarTudo();
        });
    });

    listaLembretesDia.querySelectorAll(".btnPularMes").forEach(btn => {
        btn.addEventListener("click", async () => {

            const lembrete = lembretes.find(l => l.id === Number(btn.dataset.id));
            if (!lembrete) return;

            const proxima = ocorrenciaDoMesSeguinte(lembrete, diaSelecionadoISO);

            const confirmar = confirm(
                `Esse lembrete vai começar só em ${formatarDataBrLembrete(proxima)}.\n` +
                `O vencimento de ${formatarDataBrLembrete(diaSelecionadoISO)} deixa de aparecer como atrasado.`
            );

            if (!confirmar) return;

            lembrete.dataInicio = proxima;

            await salvarLembretes();
            atualizarTudo();
        });
    });

    listaLembretesDia.querySelectorAll(".btnEditarLembrete").forEach(btn => {
        btn.addEventListener("click", () => {

            const lembrete = lembretes.find(l => l.id === Number(btn.dataset.id));
            if (!lembrete) return;

            // compra parcelada se edita na tela de Parcelas (valor, parcelas, fatura)
            if (ehParcelado(lembrete)) {
                window.location.href = `parcelas.html?editar=${lembrete.id}`;
                return;
            }

            abrirEdicaoLembrete(lembrete);
        });
    });

    listaLembretesDia.querySelectorAll(".btnExcluirLembrete").forEach(btn => {
        btn.addEventListener("click", async () => {

            const alvo = lembretes.find(l => l.id === Number(btn.dataset.id));

            const confirmar = confirm(
                alvo && ehParcelado(alvo)
                    ? `Excluir a compra parcelada "${alvo.titulo}" inteira? Todas as parcelas que faltam saem do calendário. Os pagamentos já lançados continuam no Histórico.`
                    : "Tem certeza que deseja excluir esse lembrete?"
            );
            if (!confirmar) return;

            registrarDesfazer(localStorage, "Lembrete excluído");

            const id = Number(btn.dataset.id);
            lembretes = lembretes.filter(l => l.id !== id);

            await salvarLembretes();
            fecharPainelLembrete();
            atualizarTudo();
        });
    });
}

btnAdicionarLembrete.addEventListener("click", () => {

    if (!painelLembrete.classList.contains("oculto")) {
        fecharPainelLembrete();
        return;
    }

    abrirPainelLembrete();
});

btnCancelarLembrete.addEventListener("click", fecharPainelLembrete);

btnSalvarLembrete.addEventListener("click", async () => {

    const titulo = lembreteTitulo.value.trim();

    if (!titulo) {
        alert("Dê um título para o lembrete.");
        return;
    }

    const valor = lembreteValor.value ? Number(lembreteValor.value) : null;
    const recorrente = lembreteRecorrente.checked;
    const observacao = lembreteObservacao.value.trim();

    // data em que o lembrete mensal começa a valer (ou a data do lembrete único)
    const inicioEscolhido = lembreteInicio.value || diaSelecionadoISO;
    const diaDoInicio = paraDataLocal(inicioEscolhido).getDate();

    // data em que o lembrete mensal termina (vazio = sem fim)
    const fimEscolhido = recorrente ? lembreteFim.value : "";

    if (fimEscolhido && fimEscolhido < inicioEscolhido) {
        alert("A data de término não pode ser antes da data de início.");
        return;
    }

    if (lembreteEditandoId !== null) {

        const lembrete = lembretes.find(l => l.id === lembreteEditandoId);

        // lembrete único já pago: mudar a data soltaria o pagamento da data antiga
        if (
            lembrete && !recorrente && !lembrete.recorrente &&
            lembrete.data && inicioEscolhido !== lembrete.data &&
            lembrete.pagamentos && lembrete.pagamentos[lembrete.data]
        ) {
            alert("Esse lembrete já foi pago. Desfaça o pagamento antes de mudar a data.");
            return;
        }

        // mudar de pagar para receber (ou o contrário) com lançamento já feito deixaria o lançamento errado
        if (
            lembrete && !ehLembreteDeEmprestimo(lembrete) &&
            (lembreteTipo.value === "receber") !== ehLembreteReceber(lembrete) &&
            Object.keys(lembrete.pagamentos || {}).length > 0
        ) {
            alert("Esse lembrete já tem lançamento feito. Desfaça os pagamentos antes de mudar entre pagar e receber.");
            return;
        }

        if (lembrete) {
            lembrete.titulo = titulo;
            // Ao editar lembrete mensal já existente, salva o valor por ocorrência
            // ou cria um reajuste a partir do mês selecionado, sem alterar meses passados.
            if (lembrete.recorrente && recorrente) {
                const mesSelecionado = diaSelecionadoISO.slice(0, 7);
                if (lembreteEscopoValor.value === "futuros") {
                    lembrete.reajustes = (lembrete.reajustes || [])
                        .filter(r => r.aPartirDe < mesSelecionado);
                    lembrete.reajustes.push({ aPartirDe: mesSelecionado, valor });
                    lembrete.valoresPorMes = Object.fromEntries(
                        Object.entries(lembrete.valoresPorMes || {}).filter(([mes]) => mes < mesSelecionado)
                    );
                } else {
                    lembrete.valoresPorMes = lembrete.valoresPorMes || {};
                    lembrete.valoresPorMes[mesSelecionado] = valor;
                }
            } else {
                lembrete.valor = valor;
                // vira (ou já é) lembrete único: valores de lembrete mensal não valem mais
                if (!recorrente) {
                    delete lembrete.reajustes;
                    delete lembrete.valoresPorMes;
                }
            }
            lembrete.observacao = observacao;
            lembrete.recorrente = recorrente;

            if (!ehLembreteDeEmprestimo(lembrete)) {
                lembrete.banco = lembreteBanco.value;
                lembrete.categoria = lembreteCategoria.value;

                if (lembreteTipo.value === "receber") lembrete.tipoLembrete = "receber";
                else delete lembrete.tipoLembrete;
            }

            if (recorrente) {

                lembrete.dataInicio = inicioEscolhido;

                if (fimEscolhido) lembrete.dataFim = fimEscolhido;
                else delete lembrete.dataFim;

                // o dia do mês só muda se a pessoa mexeu na data de início
                if (!lembrete.diaDoMes || inicioEscolhido !== inicioLembreteOriginal) {
                    lembrete.diaDoMes = diaDoInicio;
                }

                delete lembrete.data;

            } else {
                lembrete.data = inicioEscolhido;
                delete lembrete.diaDoMes;
                delete lembrete.dataInicio;
                delete lembrete.dataFim;
            }
        }

    } else {

        const novoLembrete = {
            id: Date.now(),
            titulo,
            valor,
            observacao,
            recorrente,
            banco: lembreteBanco.value,
            categoria: lembreteCategoria.value,
            pagamentos: {}
        };

        if (lembreteTipo.value === "receber") novoLembrete.tipoLembrete = "receber";

        if (recorrente) {
            novoLembrete.diaDoMes = diaDoInicio;
            novoLembrete.dataInicio = inicioEscolhido;
            if (fimEscolhido) novoLembrete.dataFim = fimEscolhido;
        } else {
            novoLembrete.data = inicioEscolhido;
        }

        lembretes.push(novoLembrete);
    }

    await salvarLembretes();
    fecharPainelLembrete();
    atualizarTudo();
});

// ---------------- NAVEGAÇÃO ----------------

function selecionarDia(dataISO, mesOffset) {

    fecharPainelLembrete();

    if (mesOffset !== 0) {
        referencia = new Date(paraDataLocal(dataISO).getFullYear(), paraDataLocal(dataISO).getMonth(), 1);
    }

    diaSelecionadoISO = dataISO;

    atualizarTudo();
}

function mudarMes(delta) {

    fecharPainelLembrete();

    referencia = new Date(referencia.getFullYear(), referencia.getMonth() + delta, 1);
    diaSelecionadoISO = formatarISO(referencia);

    atualizarTudo();
}

function irParaHoje() {

    fecharPainelLembrete();

    referencia = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    diaSelecionadoISO = hojeISO;

    atualizarTudo();
}

function atualizarTudo() {
    renderizarCalendario();
    calcularResumoMes();
    renderizarDia();
    renderizarLembretesDia();
}

mesAnterior.addEventListener("click", () => mudarMes(-1));
mesProximo.addEventListener("click", () => mudarMes(1));
botaoHoje.addEventListener("click", irParaHoje);

btnAdicionarDia.addEventListener("click", () => {
    window.location.href = `adicionar.html?data=${diaSelecionadoISO}&origem=calendario`;
});

// Se voltamos da tela de adicionar já sabendo o dia usado, seleciona ele.
const parametros = new URLSearchParams(window.location.search);
const dataDaUrl = parametros.get("data");

if (dataDaUrl) {
    const dataValida = paraDataLocal(dataDaUrl);
    referencia = new Date(dataValida.getFullYear(), dataValida.getMonth(), 1);
    diaSelecionadoISO = dataDaUrl;
}

// Lembrete de empréstimo que ficou sem empréstimo (apagado em outra tela):
// some do calendário.
{
    const emDia = sincronizarLembretesEmprestimo(movimentacoes, lembretes);

    if (JSON.stringify(emDia) !== JSON.stringify(lembretes)) {
        lembretes = emDia;
        salvarLembretes();
    }
}

atualizarTudo();

// Veio do Dashboard (calendario.html?data=...&lembrete=ID): destaca o lembrete do dia.
destacarItemDaUrl("lembrete", "data-lembrete-id");
