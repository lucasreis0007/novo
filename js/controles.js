import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { valorDoLembreteNaOcorrencia } from "./notificacoes-core.js";
import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair, iconeCategoria, iconeCategoriaTexto, ocorrenciaMensalValida } from "./utils.js";
import { tituloComParcela } from "./parcelas-core.js";

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// Carregado uma vez só pra resolver os ícones personalizados das categorias.
const categoriasSalvas = JSON.parse(localStorage.getItem("categorias")) || {};

// ---------------- DADOS ----------------

const movimentacoes =
    JSON.parse(localStorage.getItem("movimentacoes")) || [];

function escapar(texto) {
    return String(texto ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// ---------------- DATAS ----------------

function formatarISOGastos(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
}

function paraDataLocalGastos(dataISO) {
    const [ano, mes, dia] = dataISO.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
}

function primeiroDiaMesGastos(data) {
    return formatarISOGastos(new Date(data.getFullYear(), data.getMonth(), 1));
}

function ultimoDiaMesGastos(data) {
    return formatarISOGastos(new Date(data.getFullYear(), data.getMonth() + 1, 0));
}

// Diferença em dias, INCLUSIVA (mesma data = 1 dia).
function diferencaEmDiasGastos(inicioISO, fimISO) {
    const inicio = paraDataLocalGastos(inicioISO);
    const fim = paraDataLocalGastos(fimISO);
    return Math.round((fim - inicio) / 86400000) + 1;
}

const hojeGastos = new Date();
const hojeGastosISO = formatarISOGastos(hojeGastos);

// ---------------- "GASTO" (mesmo critério usado no resto do app:
// só Despesa conta como gasto — Resgate é entrada, ver dashboard.js/
// historico.js/relatorios.js, que usam a mesma regra) ----------------

function ehGasto(mov) {
    return mov.tipo !== "Entrada" && mov.natureza === "Despesa";
}

function movimentacoesGastoNoPeriodo(inicioISO, fimISO) {
    return movimentacoes.filter(mov =>
        ehGasto(mov) && mov.data && mov.data >= inicioISO && mov.data <= fimISO
    );
}

// ---------------- FILTRO POR CATEGORIA ----------------
// Vazio = todas as categorias. Com categorias marcadas, só os gastos
// delas entram nos números do período (total, comparação, quantidade,
// média, maior gasto e a lista por categoria).

const categoriasFiltro = new Set();

function chaveCategoria(mov) {
    return mov.categoria || "Outros";
}

// Retiradas que também podem entrar no filtro (só quando marcadas):
//  - Retirada da Reserva (natureza "Resgate")
//  - Retirada de uma meta (natureza "Transferência", com metaId)
// Sem marcar nenhuma, os números continuam sendo só de gastos (Despesa).
function ehRetirada(mov) {

    if (mov.natureza === "Resgate") return true;

    return mov.natureza === "Transferência" &&
        Boolean(mov.metaId) &&
        String(mov.categoria || "").startsWith("Retirada da meta: ");
}

function filtroTemRetirada() {
    return [...categoriasFiltro].some(chave => chavesRetirada().has(chave));
}

function movimentacoesGastoFiltradas(inicioISO, fimISO) {

    const lista = movimentacoesGastoNoPeriodo(inicioISO, fimISO);

    if (categoriasFiltro.size === 0) return lista;

    const gastos = lista.filter(mov => categoriasFiltro.has(chaveCategoria(mov)));

    const retiradas = movimentacoes.filter(mov =>
        ehRetirada(mov) &&
        mov.data && mov.data >= inicioISO && mov.data <= fimISO &&
        categoriasFiltro.has(chaveCategoria(mov))
    );

    return [...gastos, ...retiradas];
}

function totalGasto(lista) {
    return lista.reduce((soma, mov) => soma + Number(mov.valor), 0);
}

function periodoParaFiltro(filtro, personalizadoInicio, personalizadoFim) {

    switch (filtro) {

        case "hoje":
            return { inicio: hojeGastosISO, fim: hojeGastosISO };

        case "7dias": {
            const inicio = new Date(hojeGastos);
            inicio.setDate(inicio.getDate() - 6);
            return { inicio: formatarISOGastos(inicio), fim: hojeGastosISO };
        }

        case "mesAnterior": {
            const mesAnt = new Date(hojeGastos.getFullYear(), hojeGastos.getMonth() - 1, 1);
            return { inicio: primeiroDiaMesGastos(mesAnt), fim: ultimoDiaMesGastos(mesAnt) };
        }

        case "personalizado":
            if (personalizadoInicio && personalizadoFim && personalizadoInicio <= personalizadoFim) {
                return { inicio: personalizadoInicio, fim: personalizadoFim };
            }
            // Sem período válido escolhido ainda: cai no mês atual até decidir.
            return { inicio: primeiroDiaMesGastos(hojeGastos), fim: ultimoDiaMesGastos(hojeGastos) };

        case "esteMes":
        default:
            return { inicio: primeiroDiaMesGastos(hojeGastos), fim: ultimoDiaMesGastos(hojeGastos) };
    }
}

// Período imediatamente anterior, de tamanho equivalente, pra comparação
// ("Comparação com o mês anterior" generalizada pros outros filtros).
function periodoAnteriorEquivalente(filtro, periodo) {

    if (filtro === "esteMes" || filtro === "mesAnterior") {
        const [ano, mes] = periodo.inicio.split("-").map(Number);
        const mesAnt = new Date(ano, mes - 2, 1);
        return { inicio: primeiroDiaMesGastos(mesAnt), fim: ultimoDiaMesGastos(mesAnt) };
    }

    const dias = diferencaEmDiasGastos(periodo.inicio, periodo.fim);

    const fimAnterior = paraDataLocalGastos(periodo.inicio);
    fimAnterior.setDate(fimAnterior.getDate() - 1);

    const inicioAnterior = new Date(fimAnterior);
    inicioAnterior.setDate(inicioAnterior.getDate() - (dias - 1));

    return { inicio: formatarISOGastos(inicioAnterior), fim: formatarISOGastos(fimAnterior) };
}

// Texto legível de um período: "30/09" (um dia só) ou "01/09 a 30/09".
// O ano só aparece quando o período não é do ano atual.
function textoPeriodo(periodo) {

    const formatar = iso => {
        const [ano, mes, dia] = iso.split("-");
        const base = `${dia}/${mes}`;
        return Number(ano) === hojeGastos.getFullYear() ? base : `${base}/${ano}`;
    };

    return periodo.inicio === periodo.fim
        ? formatar(periodo.inicio)
        : `${formatar(periodo.inicio)} a ${formatar(periodo.fim)}`;
}

function dataBr(iso) {
    const [, mes, dia] = iso.split("-");
    return `${dia}/${mes}`;
}

// ---------------- CONTAS A PAGAR (lembretes pendentes no período) ----------------
// Mesma lógica do Calendário: lembrete mensal cai todo mês no mesmo dia
// (escorrega pro último dia se o mês for menor); a ocorrência está paga
// se existir lembrete.pagamentos[chave].

function contasAPagarNoPeriodo(inicioISO, fimISO) {

    const lembretes = JSON.parse(localStorage.getItem("lembretes")) || [];
    const pendentes = [];

    lembretes.forEach(lembrete => {

        // empréstimo (a receber) não é conta a pagar
        if (lembrete.tipoLembrete === "receber") return;

        const pagamentos = lembrete.pagamentos || {};

        if (!lembrete.recorrente) {

            if (lembrete.data && lembrete.data >= inicioISO && lembrete.data <= fimISO && !pagamentos[lembrete.data]) {
                pendentes.push({ lembrete, data: lembrete.data });
            }

            return;
        }

        if (!lembrete.diaDoMes) return;

        const cursor = paraDataLocalGastos(inicioISO);
        cursor.setDate(1);

        const limite = paraDataLocalGastos(fimISO);

        while (cursor <= limite) {

            const ano = cursor.getFullYear();
            const mes = cursor.getMonth();
            const diasNoMes = new Date(ano, mes + 1, 0).getDate();
            const dia = Math.min(lembrete.diaDoMes, diasNoMes);

            const dataISO = formatarISOGastos(new Date(ano, mes, dia));
            const chave = `${ano}-${String(mes + 1).padStart(2, "0")}`;

            if (
                dataISO >= inicioISO && dataISO <= fimISO &&
                !pagamentos[chave] &&
                ocorrenciaMensalValida(lembrete, dataISO)
            ) {
                pendentes.push({ lembrete, data: dataISO });
            }

            cursor.setMonth(cursor.getMonth() + 1);
        }
    });

    return pendentes.sort((a, b) => a.data.localeCompare(b.data));
}

function renderizarContasAPagar(periodo, totalGastoPeriodo) {

    const pendentes = contasAPagarNoPeriodo(periodo.inicio, periodo.fim);

    const total = pendentes.reduce((soma, item) => soma + (valorDoLembreteNaOcorrencia(item.lembrete, item.data) || 0), 0);
    const semValor = pendentes.filter(item => !(valorDoLembreteNaOcorrencia(item.lembrete, item.data) > 0)).length;

    document.getElementById("contasPagarTotal").textContent = moeda(total);

    const lista = document.getElementById("contasPagarLista");
    const previsao = document.getElementById("contasPagarPrevisao");

    lista.innerHTML = "";

    if (pendentes.length === 0) {
        lista.innerHTML = `<p class="sem-dados-gasto">Nenhuma conta pendente nesse período. 🎉</p>`;
        previsao.textContent = "";
        return;
    }

    pendentes.forEach(({ lembrete, data }) => {

        const atrasada = data < hojeGastosISO;

        const linha = document.createElement("div");
        linha.className = `conta-pagar-linha${atrasada ? " atrasada" : ""}`;

        linha.innerHTML = `
            <div>
                <strong>${escapar(tituloComParcela(lembrete, data))}</strong>
                <small>${dataBr(data)}${atrasada ? " · atrasada" : ""}${lembrete.categoria ? ` · ${escapar(lembrete.categoria)}` : ""}</small>
            </div>
            <span>${valorDoLembreteNaOcorrencia(lembrete, data) > 0 ? moeda(valorDoLembreteNaOcorrencia(lembrete, data)) : "sem valor"}</span>
        `;

        lista.appendChild(linha);
    });

    previsao.textContent =
        `Já gasto ${moeda(totalGastoPeriodo)} + a pagar ${moeda(total)} = previsão de ${moeda(totalGastoPeriodo + total)}` +
        (semValor > 0 ? ` (${semValor} conta${semValor > 1 ? "s" : ""} sem valor não entram na soma).` : ".");
}

// ---------------- META DE GASTOS POR MÊS ----------------
// Cada mês (AAAA-MM) possui uma meta independente; definir/editar um mês
// não altera as metas dos demais meses.

function mesAtualGastoISO() {
    return `${hojeGastos.getFullYear()}-${String(hojeGastos.getMonth() + 1).padStart(2, "0")}`;
}

const elMetaMes = document.getElementById("metaGastoMes");
elMetaMes.value = mesAtualGastoISO();

function carregarLimitesGasto() {
    let limites = {};
    try {
        const salvo = JSON.parse(localStorage.getItem("limitesGastoMensais"));
        if (salvo && typeof salvo === "object" && !Array.isArray(salvo)) limites = salvo;
    } catch (_) {}

    // Migração da antiga meta única: atribui o valor ao mês atual sem apagá-la.
    if (!Object.keys(limites).length) {
        try {
            const antiga = Number(JSON.parse(localStorage.getItem("metaGastoMensal")));
            if (antiga > 0) limites[mesAtualGastoISO()] = antiga;
        } catch (_) {}
    }
    return limites;
}

function carregarMetaGasto(mes = elMetaMes.value || mesAtualGastoISO()) {
    const valor = Number(carregarLimitesGasto()[mes]);
    return valor > 0 ? valor : 0;
}

function periodoDoMesSelecionado(mesISO) {
    const [ano, mes] = mesISO.split("-").map(Number);
    const inicio = `${mesISO}-01`;
    const fim = formatarISOGastos(new Date(ano, mes, 0));
    return { inicio, fim };
}

function renderizarMetaGasto() {
    const mesISO = elMetaMes.value || mesAtualGastoISO();
    const meta = carregarMetaGasto(mesISO);
    const conteudo = document.getElementById("metaGastoConteudo");
    const botao = document.getElementById("btnEditarMetaGasto");
    const periodo = periodoDoMesSelecionado(mesISO);
    const gasto = totalGasto(movimentacoesGastoNoPeriodo(periodo.inicio, periodo.fim));

    botao.textContent = meta > 0 ? "✏️ Editar limite" : "✏️ Definir limite";

    if (meta <= 0) {
        conteudo.innerHTML = `<p class="meta-gasto-vazio">Defina um limite para ${mesISO}. Cada mês pode ter um valor diferente.</p>`;
        return;
    }

    const percentual = (gasto / meta) * 100;
    const restante = meta - gasto;
    const classe = percentual >= 100 ? "estourou" : percentual >= 80 ? "perto" : "ok";

    const [anoSelecionado, mesSelecionado] = mesISO.split("-").map(Number);
    const mesAtual = mesISO === mesAtualGastoISO();
    const diasNoMes = new Date(anoSelecionado, mesSelecionado, 0).getDate();
    const diaReferencia = mesAtual ? hojeGastos.getDate() : (mesISO < mesAtualGastoISO() ? diasNoMes : 0);
    const diasRestantes = Math.max(0, diasNoMes - diaReferencia);

    let situacao;
    if (restante < 0) {
        situacao = `🚨 Você passou ${moeda(Math.abs(restante))} do limite.`;
    } else if (restante === 0) {
        situacao = "⚠️ Você chegou exatamente ao limite.";
    } else {
        situacao = `Restam ${moeda(restante)}` +
            (diasRestantes > 0 ? ` — média de ${moeda(restante / diasRestantes)} por dia nos ${diasRestantes} dia${diasRestantes > 1 ? "s" : ""} restantes.` : ".");
    }

    conteudo.innerHTML = `
        <div class="meta-gasto-valores">
            <strong>${moeda(gasto)}</strong>
            <span>de ${moeda(meta)} (${percentual.toFixed(0)}%)</span>
        </div>
        <div class="barra">
            <div class="progresso meta-${classe}" style="width:${Math.min(100, Math.max(0, percentual))}%"></div>
        </div>
        <p class="meta-gasto-situacao ${classe}">${situacao}</p>
    `;
}

const elMetaEdicao = document.getElementById("metaGastoEdicao");
const elMetaInput = document.getElementById("metaGastoInput");

document.getElementById("btnEditarMetaGasto").addEventListener("click", () => {
    const aberto = elMetaEdicao.style.display !== "none";
    elMetaEdicao.style.display = aberto ? "none" : "block";
    if (!aberto) {
        const meta = carregarMetaGasto();
        elMetaInput.value = meta > 0 ? meta : "";
        elMetaInput.focus();
    }
});

elMetaMes.addEventListener("change", () => {
    elMetaEdicao.style.display = "none";
    renderizarMetaGasto();
});

document.getElementById("btnCancelarMetaGasto").addEventListener("click", () => {
    elMetaEdicao.style.display = "none";
});

document.getElementById("btnSalvarMetaGasto").addEventListener("click", async () => {
    const valor = Number(elMetaInput.value);
    if (!(valor > 0)) {
        alert("Digite um valor maior que zero.");
        return;
    }
    const limites = carregarLimitesGasto();
    limites[elMetaMes.value || mesAtualGastoISO()] = Math.round(valor * 100) / 100;
    await localStorage.setItem("limitesGastoMensais", JSON.stringify(limites));
    elMetaEdicao.style.display = "none";
    renderizarMetaGasto();
});

document.getElementById("btnRemoverMetaGasto").addEventListener("click", async () => {
    const mes = elMetaMes.value || mesAtualGastoISO();
    if (carregarMetaGasto(mes) > 0 && !confirm(`Remover o limite de gastos de ${mes}?`)) return;
    registrarDesfazer(localStorage, "Limite de gastos removido");
    const limites = carregarLimitesGasto();
    delete limites[mes];
    await localStorage.setItem("limitesGastoMensais", JSON.stringify(limites));
    // Impede que a antiga meta única seja migrada novamente após removê-la.
    await localStorage.setItem("metaGastoMensal", JSON.stringify(0));
    elMetaEdicao.style.display = "none";
    renderizarMetaGasto();
});

// ---------------- ESTADO DO FILTRO ----------------

let filtroGastoAtivo = "esteMes";

const elFiltrosGasto = document.getElementById("filtrosGasto");
const elPeriodoPersonalizado = document.getElementById("periodoPersonalizado");
const elPersonalizadoInicio = document.getElementById("personalizadoInicio");
const elPersonalizadoFim = document.getElementById("personalizadoFim");

const rotulosFiltroGasto = {
    hoje: "hoje",
    "7dias": "nos últimos 7 dias",
    esteMes: "este mês",
    mesAnterior: "no mês anterior",
    personalizado: "no período escolhido"
};

// ---------------- RENDERIZAÇÃO: CONTROLES ----------------

function atualizarQuantoGastei() {

    const periodo = periodoParaFiltro(
        filtroGastoAtivo,
        elPersonalizadoInicio ? elPersonalizadoInicio.value : "",
        elPersonalizadoFim ? elPersonalizadoFim.value : ""
    );

    const gastosPeriodo = movimentacoesGastoFiltradas(periodo.inicio, periodo.fim);
    const total = totalGasto(gastosPeriodo);

    // total do período SEM o filtro de categoria (usado na previsão de contas a pagar)
    const totalGeralPeriodo = totalGasto(movimentacoesGastoNoPeriodo(periodo.inicio, periodo.fim));

    // ---- cards fixos: hoje / 7 dias / este mês (sempre visíveis, não mudam com o filtro) ----

    const pHoje = periodoParaFiltro("hoje");
    const p7Dias = periodoParaFiltro("7dias");
    const pMes = periodoParaFiltro("esteMes");

    document.getElementById("gastoHojeFixo").textContent =
        moeda(totalGasto(movimentacoesGastoNoPeriodo(pHoje.inicio, pHoje.fim)));

    document.getElementById("gasto7DiasFixo").textContent =
        moeda(totalGasto(movimentacoesGastoNoPeriodo(p7Dias.inicio, p7Dias.fim)));

    document.getElementById("gastoMesFixo").textContent =
        moeda(totalGasto(movimentacoesGastoNoPeriodo(pMes.inicio, pMes.fim)));

    // ---- total do período selecionado ----

    document.getElementById("gastoTotalRotulo").textContent =
        `${filtroTemRetirada() ? "Total (gastos e retiradas)" : "Total gasto"} ${rotulosFiltroGasto[filtroGastoAtivo] || "no período selecionado"}` +
        (categoriasFiltro.size > 0
            ? ` (${categoriasFiltro.size} categoria${categoriasFiltro.size > 1 ? "s" : ""})`
            : "");

    document.getElementById("gastoTotalPeriodo").textContent = moeda(total);

    // ---- comparação com o período anterior equivalente ----

    const periodoAnterior = periodoAnteriorEquivalente(filtroGastoAtivo, periodo);
    const totalAnterior = totalGasto(
        movimentacoesGastoFiltradas(periodoAnterior.inicio, periodoAnterior.fim)
    );

    const elComparacao = document.getElementById("gastoComparacao");

    // datas do período usado na comparação
    const datasAnterior = textoPeriodo(periodoAnterior);

    document.getElementById("gastoPeriodoDatas").textContent = `📅 ${textoPeriodo(periodo)}`;

    if (totalAnterior === 0) {
        elComparacao.textContent = total > 0
            ? `Sem gastos no período anterior (${datasAnterior}) para comparar.`
            : "Sem dados suficientes para comparar ainda.";
    } else {
        const diferenca = total - totalAnterior;
        const percentual = (diferenca / totalAnterior) * 100;
        const subiu = diferenca > 0;
        const ficouIgual = diferenca === 0;

        elComparacao.textContent = ficouIgual
            ? `Igual ao período anterior, ${datasAnterior} (${moeda(totalAnterior)}).`
            : `${subiu ? "🔺" : "🔻"} ${Math.abs(percentual).toFixed(0)}% ${subiu ? "a mais" : "a menos"} que no período anterior, ${datasAnterior} (${moeda(totalAnterior)}).`;
    }

    // ---- quantidade de despesas ----

    document.getElementById("gastoQuantidade").textContent = gastosPeriodo.length;

    // ---- média diária ----

    const dias = Math.max(1, diferencaEmDiasGastos(periodo.inicio, periodo.fim));
    document.getElementById("gastoMedia").textContent = moeda(total / dias);

    // ---- maior gasto ----

    const elMaior = document.getElementById("gastoMaior");

    if (gastosPeriodo.length === 0) {
        elMaior.textContent = "—";
    } else {
        const maior = gastosPeriodo.reduce(
            (atual, mov) => Number(mov.valor) > Number(atual.valor) ? mov : atual
        );
        elMaior.textContent = `${moeda(Number(maior.valor))} · ${iconeCategoriaTexto(maior.categoria, categoriasSalvas)} ${maior.categoria}`;
    }

    // ---- categoria que mais gastei + gastos por categoria ----

    const porCategoria = {};

    gastosPeriodo.forEach(mov => {
        const cat = mov.categoria || "Outros";
        porCategoria[cat] = (porCategoria[cat] || 0) + Number(mov.valor);
    });

    const categoriasOrdenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);

    document.getElementById("gastoCategoriaTop").textContent =
        categoriasOrdenadas.length > 0
            ? `${iconeCategoriaTexto(categoriasOrdenadas[0][0], categoriasSalvas)} ${categoriasOrdenadas[0][0]} (${moeda(categoriasOrdenadas[0][1])})`
            : "—";

    // ---- categorias do período anterior (pra comparar categoria por categoria) ----

    const porCategoriaAnterior = {};

    movimentacoesGastoFiltradas(periodoAnterior.inicio, periodoAnterior.fim).forEach(mov => {
        const cat = mov.categoria || "Outros";
        porCategoriaAnterior[cat] = (porCategoriaAnterior[cat] || 0) + Number(mov.valor);
    });

    renderizarGastosPorCategoria(categoriasOrdenadas, total, gastosPeriodo, porCategoriaAnterior, datasAnterior);

    renderizarContasAPagar(periodo, totalGeralPeriodo);

    renderizarMetaGasto();
}

function renderizarGastosPorCategoria(categoriasOrdenadas, total, gastosPeriodo, porCategoriaAnterior, datasAnterior) {

    const container = document.getElementById("listaGastosPorCategoria");
    container.innerHTML = "";

    const temBaseAnterior = Object.keys(porCategoriaAnterior).length > 0;

    if (categoriasOrdenadas.length === 0 && !temBaseAnterior) {
        container.innerHTML = `<p class="sem-dados-gasto">Nenhum gasto nesse período.</p>`;
        return;
    }

    if (categoriasOrdenadas.length === 0) {
        container.innerHTML = `<p class="sem-dados-gasto">Nenhum gasto nesse período.</p>`;
    }

    categoriasOrdenadas.forEach(([categoria, valor]) => {

        const percentual = total > 0 ? (valor / total) * 100 : 0;

        // ---- comparação com o período anterior ----
        let comparacaoHtml = "";

        if (temBaseAnterior) {

            const anterior = porCategoriaAnterior[categoria] || 0;

            if (anterior === 0) {
                comparacaoHtml = `<span class="cat-comparacao novo">🆕 Sem gasto em ${datasAnterior}</span>`;
            } else {
                const variacao = ((valor - anterior) / anterior) * 100;

                if (Math.abs(variacao) < 1) {
                    comparacaoHtml = `<span class="cat-comparacao igual">= Igual a ${datasAnterior} (${moeda(anterior)})</span>`;
                } else {
                    const subiu = variacao > 0;
                    comparacaoHtml = `<span class="cat-comparacao ${subiu ? "subiu" : "desceu"}">${subiu ? "🔺 +" : "🔻 -"}${Math.abs(variacao).toFixed(0)}% vs ${datasAnterior} (${moeda(anterior)})</span>`;
                }
            }
        }

        // ---- lançamentos da categoria (aparecem ao tocar) ----
        const lancamentos = gastosPeriodo
            .filter(mov => (mov.categoria || "Outros") === categoria)
            .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);

        const linha = document.createElement("div");
        linha.className = "linha-categoria-gasto";

        linha.innerHTML = `
            <button type="button" class="linha-categoria-botao" aria-expanded="false">
                <div class="linha-categoria-topo">
                    <span><span class="seta-categoria">▸</span> ${iconeCategoria(categoria, categoriasSalvas)} ${escapar(categoria)}</span>
                    <span>${moeda(valor)} <small>· ${percentual.toFixed(0)}%</small></span>
                </div>
                <div class="barra">
                    <div class="progresso" style="width:${percentual}%"></div>
                </div>
                ${comparacaoHtml}
            </button>
            <div class="lancamentos-categoria" style="display:none;">
                ${lancamentos.map(mov => `
                    <div class="lancamento-categoria">
                        <div>
                            <strong>${escapar(mov.descricao || "Sem descrição")}</strong>
                            <small>${dataBr(mov.data)}${mov.banco ? ` · ${escapar(mov.banco)}` : ""}</small>
                        </div>
                        <span>${moeda(Number(mov.valor))}</span>
                    </div>
                `).join("")}
            </div>
        `;

        const botao = linha.querySelector(".linha-categoria-botao");
        const detalhes = linha.querySelector(".lancamentos-categoria");
        const seta = linha.querySelector(".seta-categoria");

        botao.addEventListener("click", () => {

            const aberto = detalhes.style.display !== "none";

            detalhes.style.display = aberto ? "none" : "block";
            seta.textContent = aberto ? "▸" : "▾";
            botao.setAttribute("aria-expanded", String(!aberto));
        });

        container.appendChild(linha);
    });

    // categorias que tinham gasto no período anterior e agora não têm
    const zeradas = Object.entries(porCategoriaAnterior)
        .filter(([categoria]) => !categoriasOrdenadas.some(([nome]) => nome === categoria))
        .sort((a, b) => b[1] - a[1]);

    if (zeradas.length > 0) {

        const bloco = document.createElement("div");
        bloco.className = "categorias-zeradas";

        bloco.innerHTML = `
            <h4>Sem gastos agora (tinham em ${datasAnterior})</h4>
            ${zeradas.map(([categoria, valor]) => `
                <div class="categoria-zerada">
                    <span>${iconeCategoria(categoria, categoriasSalvas)} ${escapar(categoria)}</span>
                    <span>🔻 antes ${moeda(valor)}</span>
                </div>
            `).join("")}
        `;

        container.appendChild(bloco);
    }
}

// ---------------- FILTRO POR CATEGORIA: CHIPS ----------------

const elChipsCategorias = document.getElementById("chipsCategorias");
const elBtnLimparCategorias = document.getElementById("btnLimparCategorias");
const elAvisoFiltroCategorias = document.getElementById("avisoFiltroCategorias");

// Categorias de gasto cadastradas + qualquer categoria que já tenha
// gasto lançado (mesmo que tenha sido apagada depois).
function listaDeCategoriasDeGasto() {

    const nomes = new Set();

    const cadastradas = Array.isArray(categoriasSalvas.saida) ? categoriasSalvas.saida : [];

    cadastradas
        .filter(c => c && c.nome && c.natureza === "Despesa")
        .forEach(c => nomes.add(c.nome));

    movimentacoes.filter(ehGasto).forEach(mov => nomes.add(chaveCategoria(mov)));

    return [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// Retirada da Reserva + uma retirada para cada meta cadastrada.
// Cada item: { chave (como fica gravado na movimentação), rotulo }
function listaDeRetiradas() {

    const itens = [];
    const vistas = new Set();

    const adicionar = (chave, rotulo) => {
        if (!chave || vistas.has(chave)) return;
        vistas.add(chave);
        itens.push({ chave, rotulo });
    };

    const cadastradas = Array.isArray(categoriasSalvas.saida) ? categoriasSalvas.saida : [];

    cadastradas
        .filter(c => c && c.nome && c.natureza === "Resgate")
        .forEach(c => adicionar(c.nome, `🏧 ${c.nome}`));

    const metas = JSON.parse(localStorage.getItem("metas")) || [];

    [...metas]
        .filter(meta => meta && meta.nome)
        .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"))
        .forEach(meta => adicionar(`Retirada da meta: ${meta.nome}`, `🎯 Retirada da meta: ${meta.nome}`));

    // retiradas já lançadas (mesmo de meta que foi apagada ou renomeada)
    movimentacoes.filter(ehRetirada).forEach(mov => {
        const chave = chaveCategoria(mov);
        adicionar(chave, `${mov.natureza === "Resgate" ? "🏧" : "🎯"} ${chave}`);
    });

    return itens;
}

function chavesRetirada() {
    return new Set(listaDeRetiradas().map(item => item.chave));
}

function renderizarChipsCategorias() {

    const nomes = listaDeCategoriasDeGasto();
    const retiradas = listaDeRetiradas();

    elChipsCategorias.innerHTML = "";

    const chipTodas = document.createElement("button");
    chipTodas.type = "button";
    chipTodas.className = `filtro-gasto-chip${categoriasFiltro.size === 0 ? " ativo" : ""}`;
    chipTodas.textContent = "Todas";
    chipTodas.addEventListener("click", () => {
        categoriasFiltro.clear();
        aplicarFiltroCategorias();
    });
    elChipsCategorias.appendChild(chipTodas);

    nomes.forEach(nome => {

        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = `filtro-gasto-chip${categoriasFiltro.has(nome) ? " ativo" : ""}`;
        chip.setAttribute("aria-pressed", String(categoriasFiltro.has(nome)));
        chip.textContent = `${iconeCategoriaTexto(nome, categoriasSalvas)} ${nome}`;

        chip.addEventListener("click", () => {

            if (categoriasFiltro.has(nome)) {
                categoriasFiltro.delete(nome);
            } else {
                categoriasFiltro.add(nome);
            }

            aplicarFiltroCategorias();
        });

        elChipsCategorias.appendChild(chip);
    });

    retiradas.forEach(item => {

        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = `filtro-gasto-chip${categoriasFiltro.has(item.chave) ? " ativo" : ""}`;
        chip.setAttribute("aria-pressed", String(categoriasFiltro.has(item.chave)));
        chip.textContent = item.rotulo;

        chip.addEventListener("click", () => {

            if (categoriasFiltro.has(item.chave)) {
                categoriasFiltro.delete(item.chave);
            } else {
                categoriasFiltro.add(item.chave);
            }

            aplicarFiltroCategorias();
        });

        elChipsCategorias.appendChild(chip);
    });

    const filtrando = categoriasFiltro.size > 0;

    elBtnLimparCategorias.style.display = filtrando ? "inline" : "none";

    elAvisoFiltroCategorias.style.display = filtrando ? "block" : "none";
    elAvisoFiltroCategorias.textContent = filtrando
        ? "Filtro valendo para o total do período, a comparação e os detalhes abaixo. Hoje / 7 dias / Este mês, a meta de gasto e as contas a pagar continuam com todos os gastos. Retiradas da reserva e das metas só entram nos números quando você as marca."
        : "";
}

function aplicarFiltroCategorias() {
    renderizarChipsCategorias();
    atualizarQuantoGastei();
}

elBtnLimparCategorias.addEventListener("click", () => {
    categoriasFiltro.clear();
    aplicarFiltroCategorias();
});

// ---------------- FILTROS: EVENTOS ----------------

if (elFiltrosGasto) {

    elFiltrosGasto.querySelectorAll(".filtro-gasto-chip").forEach(botao => {

        botao.addEventListener("click", () => {

            elFiltrosGasto.querySelectorAll(".filtro-gasto-chip").forEach(b => b.classList.remove("ativo"));
            botao.classList.add("ativo");

            filtroGastoAtivo = botao.dataset.filtro;

            elPeriodoPersonalizado.style.display = filtroGastoAtivo === "personalizado" ? "flex" : "none";

            atualizarQuantoGastei();
        });
    });
}

if (elPersonalizadoInicio) {
    elPersonalizadoInicio.addEventListener("change", () => {
        if (filtroGastoAtivo === "personalizado") atualizarQuantoGastei();
    });
}

if (elPersonalizadoFim) {
    elPersonalizadoFim.addEventListener("change", () => {
        if (filtroGastoAtivo === "personalizado") atualizarQuantoGastei();
    });
}

renderizarChipsCategorias();
atualizarQuantoGastei();
