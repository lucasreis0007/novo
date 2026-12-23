import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair, iconeCategoria, iconeMovimentacao, iconeCategoriaTexto, ocorrenciaMensalValida, iconeCalendarioHTML } from "./utils.js";
import { ehMovEmprestimo, ehDividaPerdoada, totaisEmprestimos, idsParaExcluir, sincronizarLembretesEmprestimo, NATUREZA_PERDAO, NATUREZA_EMPRESTIMO, NATUREZA_DEVOLUCAO } from "./emprestimos-core.js";
import { ehParcelado, tituloComParcela } from "./parcelas-core.js";
import { valorDoLembreteNaOcorrencia } from "./notificacoes-core.js";


// Torna qualquer item do Dashboard clicável: leva para a página do item
// (a página de destino rola até ele e dá um destaque rápido).
// Cliques em botões/links/campos dentro do item continuam funcionando normalmente.
function tornarClicavel(elemento, url) {
    elemento.classList.add("item-clicavel");
    elemento.setAttribute("role", "link");
    elemento.tabIndex = 0;
    elemento.addEventListener("click", evento => {
        if (evento.target.closest("button, a, input, select, textarea, label")) return;
        window.location.href = url;
    });
    elemento.addEventListener("keydown", evento => {
        if (evento.target !== elemento) return;
        if (evento.key === "Enter" || evento.key === " ") {
            evento.preventDefault();
            window.location.href = url;
        }
    });
}

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// Carregado uma vez só pra resolver os ícones personalizados das categorias.
const categoriasSalvas = JSON.parse(localStorage.getItem("categorias")) || {};

// Metas (pra mostrar o ícone escolhido nos lançamentos de meta).
const metasParaIcone = JSON.parse(localStorage.getItem("metas")) || [];

const movimentacoes =
    JSON.parse(localStorage.getItem("movimentacoes")) || [];

function formatarDataBR(iso) {
    const [ano, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${ano}`;
}

// ---------------- RESUMO (com filtro de período) ----------------
// Sem filtro: números desde o primeiro dia (como sempre foi).
// Com filtro ("de" / "até"): só entram as movimentações dentro do
// período, e Patrimônio/Saldo passam a mostrar a VARIAÇÃO no período
// (quanto subiu ou desceu), já que o total acumulado não faz sentido
// recortado por data.

function atualizarResumo(inicio, fim) {

    const filtrando = Boolean(inicio || fim);

    const hojeResumo = new Date();
    const hojeResumoISO = `${hojeResumo.getFullYear()}-${String(hojeResumo.getMonth() + 1).padStart(2, "0")}-${String(hojeResumo.getDate()).padStart(2, "0")}`;

    const lista = movimentacoes.filter(mov => {

        const dia = mov.data || "";

        // Sem filtro, lançamentos futuros não alteram saldo/patrimônio disponível
        // antes da data prevista. Eles passam a contar quando chega o dia.
        if (!filtrando && dia && dia > hojeResumoISO) return false;
        if (!filtrando) return true;

        if (inicio && dia < inicio) return false;
        if (fim && dia > fim) return false;

        return true;
    });

    let saldoDisponivel = 0;
    let patrimonioTotal = 0;

    let entradas = 0;
    let despesas = 0;
    let reservas = 0;
    let investimentos = 0;

    // Empréstimos: o que você emprestou (a receber) menos o que você deve
    // (a pagar). Entra no patrimônio, mas fora de entradas e despesas.
    let emprestimosLiquido = 0;

    lista.forEach((mov) => {

        // Empréstimo e devolução mexem no saldo das contas, mas não são
        // receita nem gasto. O que sai da conta vira "a receber"; o que
        // entra por empréstimo vira "a pagar" (o patrimônio não muda).
        // Perdão: o que faltava receber vira perda (despesa).
        if (ehMovEmprestimo(mov)) {

            const valorMov = Number(mov.valor);

            // dívida minha perdoada: o "a pagar" diminui, sem receita nem gasto
            if (ehDividaPerdoada(mov)) {
                emprestimosLiquido += valorMov;
                return;
            }

            if (mov.natureza === NATUREZA_PERDAO) {
                despesas += valorMov;
                emprestimosLiquido -= valorMov;
                return;
            }

            const delta = mov.tipo === "Entrada" ? valorMov : -valorMov;

            saldoDisponivel += delta;
            emprestimosLiquido -= delta;

            return;
        }

        // Transferência entre contas próprias: dinheiro sai de um banco e
        // entra em outro, mas não é receita nem despesa de verdade, então
        // não deve contar em "entradas"/"despesas" — só passa pelo saldo
        // disponível (que fica igual no total, já que uma perna soma e a
        // outra subtrai o mesmo valor).
        if (mov.natureza === "Transferência") {

            if (mov.tipo === "Entrada") {
                saldoDisponivel += mov.valor;
            } else {
                saldoDisponivel -= mov.valor;
            }

            // Retirada da meta: o valor entra na conta (acima) e sai da meta
            // (o total de metas é calculado a partir das próprias metas).
            // Não mexe em "reservas".

            return;
        }

        // Rendimento: dinheiro que a reserva já rendeu sozinha (juros,
        // rendimento de conta digital etc). Só soma na reserva — nunca
        // esteve no saldo disponível, então não mexe em banco nenhum.
        // Rendimento de meta: dinheiro novo que a meta ganhou sozinha. Não
        // sai de conta nenhuma (não mexe em saldo); já está no total de
        // Metas, que vem do valor guardado em cada meta.
        if (mov.natureza === "RendimentoMeta") {
            return;
        }

        if (mov.natureza === "Rendimento") {
            reservas += mov.valor;
            return;
        }

        // Retirada da reserva: sai da reserva e entra no saldo disponível
        // (aparece nas opções de Entrada, mas checamos pela natureza aqui
        // pra continuar funcionando com lançamentos antigos salvos como
        // Saída também).
        if (mov.natureza === "Resgate") {
            reservas -= mov.valor;
            entradas += mov.valor;
            saldoDisponivel += mov.valor;
            return;
        }

        if (mov.tipo === "Entrada") {

            entradas += mov.valor;

            saldoDisponivel += mov.valor;

        } else {

            switch (mov.natureza) {

                case "Despesa":
                    despesas += mov.valor;
                    saldoDisponivel -= mov.valor;
                    break;

                case "Reserva":
                    reservas += mov.valor;
                    saldoDisponivel -= mov.valor;
                    break;

                case "Investimento":
                    investimentos += mov.valor;
                    saldoDisponivel -= mov.valor;
                    break;

                // Aporte em meta: sai da conta e vai para a meta. Fica numa
                // seção própria (Metas), separada das Reservas.
                case "Meta":
                    saldoDisponivel -= mov.valor;
                    break;
            }

        }

    });

    // Metas: sem filtro, é o que está guardado hoje em cada meta. Com
    // filtro, é quanto entrou (aportes) menos o que saiu (retiradas) no
    // período.
    const metasSalvasResumo = JSON.parse(localStorage.getItem("metas") || "[]");
    const listaMetasResumo = Array.isArray(metasSalvasResumo) ? metasSalvasResumo : Object.values(metasSalvasResumo || {});

    // Caixinhas (dinheiro separado) ficam à parte das metas, mas entram no patrimônio.
    const ehCaixinhaLanc = mov => /^(Retirada da caixinha|Caixinha): /.test(mov.categoria || "");

    const somarMetasDoPeriodo = (filtro) => lista.reduce((soma, mov) => {
        if (!filtro(mov)) return soma;
        if (mov.natureza === "Meta" || mov.natureza === "RendimentoMeta") return soma + Number(mov.valor || 0);
        if (mov.natureza === "Transferência" && mov.metaId) return soma - Number(mov.valor || 0);
        return soma;
    }, 0);

    const somarMetasGuardadas = (tipoCaixinha) => listaMetasResumo
        .filter(meta => (meta?.tipo === "caixinha") === tipoCaixinha)
        .reduce((soma, meta) => soma + (Number(meta?.valorAtual) || 0), 0);

    // Metas: sem filtro, é o que está guardado hoje em cada meta. Com
    // filtro, é quanto entrou (aportes) menos o que saiu (retiradas) no
    // período.
    const totalMetas = filtrando
        ? somarMetasDoPeriodo(mov => !ehCaixinhaLanc(mov))
        : somarMetasGuardadas(false);

    const totalCaixinhas = filtrando
        ? somarMetasDoPeriodo(ehCaixinhaLanc)
        : somarMetasGuardadas(true);

    // Patrimônio inclui explicitamente o dinheiro guardado nas metas.
    // Aporte em meta já foi descontado do saldo disponível; somamos aqui
    // o saldo atual de cada meta para não deixar esse dinheiro de fora.
    patrimonioTotal =
        saldoDisponivel + reservas + investimentos + totalMetas + totalCaixinhas + emprestimosLiquido;

    const detalhePatrimonio = document.getElementById("detalhePatrimonio");
    if (detalhePatrimonio) {
        detalhePatrimonio.textContent = filtrando
            ? "Variação no período selecionado"
            : "";
        detalhePatrimonio.style.display = filtrando ? "" : "none";
    }

    // Cards "A receber" / "A pagar": situação de hoje, sem o filtro de período.
    const totaisEmp = totaisEmprestimos(movimentacoes);

    document.getElementById("totalAReceber").textContent = moeda(totaisEmp.aReceber);
    document.getElementById("totalAPagar").textContent = moeda(totaisEmp.aPagar);

    document.getElementById("rotuloPatrimonio").textContent =
        filtrando ? "💎 Variação do patrimônio no período" : "💎 Patrimônio Total";

    document.getElementById("rotuloSaldo").textContent =
        filtrando ? "💳 Variação do saldo no período" : "💳 Saldo Disponível";

    const aviso = document.getElementById("avisoPeriodo");

    if (filtrando) {
        const de = inicio ? formatarDataBR(inicio) : "o início";
        const ate = fim ? formatarDataBR(fim) : "hoje";
        aviso.textContent = `Mostrando de ${de} até ${ate}`;
        aviso.style.display = "block";
    } else {
        aviso.textContent = "";
        aviso.style.display = "none";
    }

    document.getElementById("patrimonioTotal").textContent = moeda(patrimonioTotal);
    document.getElementById("saldoDisponivel").textContent = moeda(saldoDisponivel);

    document.getElementById("totalEntradas").textContent = moeda(entradas);
    document.getElementById("totalDespesas").textContent = moeda(despesas);
    document.getElementById("totalReservas").textContent = moeda(reservas);
    document.getElementById("totalMetas").textContent = moeda(totalMetas);
    const elTotalCaixinhas = document.getElementById("totalCaixinhas");
    if (elTotalCaixinhas) elTotalCaixinhas.textContent = moeda(totalCaixinhas);
    document.getElementById("totalInvestimentos").textContent = moeda(investimentos);
}

const filtroInicio = document.getElementById("filtroInicio");
const filtroFim = document.getElementById("filtroFim");

function aplicarFiltro() {

    if (filtroInicio.value && filtroFim.value && filtroInicio.value > filtroFim.value) {
        alert("A data inicial não pode ser depois da data final.");
        return;
    }

    atualizarResumo(filtroInicio.value, filtroFim.value);
}

document.getElementById("btnFiltrarPeriodo").addEventListener("click", aplicarFiltro);

document.getElementById("btnMesAtual").addEventListener("click", () => {

    const hoje = new Date();
    const ano = hoje.getFullYear();
    const mes = String(hoje.getMonth() + 1).padStart(2, "0");
    const ultimoDia = String(new Date(ano, hoje.getMonth() + 1, 0).getDate()).padStart(2, "0");

    filtroInicio.value = `${ano}-${mes}-01`;
    filtroFim.value = `${ano}-${mes}-${ultimoDia}`;

    aplicarFiltro();
});

document.getElementById("btnLimparPeriodo").addEventListener("click", () => {

    filtroInicio.value = "";
    filtroFim.value = "";

    atualizarResumo("", "");
});

atualizarResumo("", "");

// ---------------- CONTAS (BANCOS) ----------------

function carregarBancos() {

    let bancos = JSON.parse(localStorage.getItem("bancos"));

    if (bancos === null) {

        bancos = [
            { id: 1, nome: "Nubank", emoji: "🟣", cor: 0 },
            { id: 2, nome: "Inter", emoji: "🟠", cor: 1 },
            { id: 3, nome: "Mercado Pago", emoji: "⚫", cor: 2 },
            { id: 4, nome: "Dinheiro", emoji: "🟢", cor: 3 }
        ];

        localStorage.setItem("bancos", JSON.stringify(bancos));
    }

    return bancos;
}

function calcularSaldoBanco(nomeBanco) {

    let saldo = 0;
    const hojeBanco = new Date();
    const hojeBancoISO = `${hojeBanco.getFullYear()}-${String(hojeBanco.getMonth() + 1).padStart(2, "0")}-${String(hojeBanco.getDate()).padStart(2, "0")}`;

    movimentacoes.forEach(mov => {

        if (mov.banco !== nomeBanco) return;
        // Lançamentos futuros aparecem na previsão, mas não no saldo atual da conta.
        if (mov.data && mov.data > hojeBancoISO) return;

        // Retirada da reserva entra nessa conta, então soma como entrada.
        if (mov.tipo === "Entrada" || mov.natureza === "Resgate") {
            saldo += Number(mov.valor);
        } else {
            saldo -= Number(mov.valor);
        }

    });

    return saldo;
}

function renderizarContas() {

    const bancos = carregarBancos();
    const listaContas = document.getElementById("listaContas");

    listaContas.innerHTML = "";

    if (bancos.length === 0) {
        listaContas.innerHTML = `
            <div class="vazio">
                <h2>Nenhuma conta cadastrada.</h2>
                <p>Cadastre uma conta na página de Bancos.</p>
            </div>
        `;
        return;
    }

    bancos.forEach(banco => {

        const saldo = calcularSaldoBanco(banco.nome);

        const card = document.createElement("div");
        card.className = `conta cor-${banco.cor}`;

        card.innerHTML = `
            <div>
                <h3>${banco.emoji} ${banco.nome}</h3>
                <p>Saldo disponível</p>
            </div>
            <strong>${moeda(saldo)}</strong>
        `;

        tornarClicavel(card, `bancos.html?conta=${encodeURIComponent(banco.id)}`);

        listaContas.appendChild(card);
    });
}

renderizarContas();

// Navegação por toque e pelos indicadores do carrossel financeiro.
(function configurarCarrosselFinanceiro() {
    const trilho = document.getElementById("financeiroTrilho");
    const dots = Array.from(document.querySelectorAll(".financeiro-dot"));
    if (!trilho || dots.length === 0) return;

    function selecionarSlide(indice) {
        const slide = trilho.children[indice];
        if (!slide) return;
        trilho.scrollTo({ left: indice * trilho.clientWidth, behavior: "smooth" });
        atualizarIndicador(indice);
    }

    function atualizarIndicador(indice) {
        dots.forEach((dot, i) => {
            dot.classList.toggle("ativo", i === indice);
            if (i === indice) dot.setAttribute("aria-current", "true");
            else dot.removeAttribute("aria-current");
        });
    }

    dots.forEach((dot, indice) => {
        dot.addEventListener("click", () => selecionarSlide(indice));
    });

    let rafPendente = false;
    trilho.addEventListener("scroll", () => {
        if (rafPendente) return;
        rafPendente = true;
        requestAnimationFrame(() => {
            const largura = trilho.clientWidth || 1;
            const indice = Math.max(0, Math.min(dots.length - 1, Math.round(trilho.scrollLeft / largura)));
            atualizarIndicador(indice);
            rafPendente = false;
        });
    }, { passive: true });
})();

// ---------------- METAS ----------------

function carregarMetas() {

    let metas = JSON.parse(localStorage.getItem("metas"));

    if (metas === null) {

        metas = [
            {
                id: 1,
                emoji: "🚗",
                nome: "CNH",
                valorObjetivo: 3000,
                valorAtual: 0
            },
            {
                id: 2,
                emoji: "🛡️",
                nome: "Reserva",
                valorObjetivo: 5000,
                valorAtual: 0
            }
        ];

        localStorage.setItem("metas", JSON.stringify(metas));
    }

    return metas;
}

function renderizarMetasDashboard() {

    // caixinhas têm card próprio no resumo e tela própria
    const metas = carregarMetas().filter(m => m.tipo !== "caixinha");
    const listaMetasDash = document.getElementById("listaMetasDash");

    listaMetasDash.innerHTML = "";

    if (metas.length === 0) {
        listaMetasDash.innerHTML = `
            <div class="vazio">
                <h2>Nenhuma meta cadastrada.</h2>
                <p>Crie uma meta na página de Metas.</p>
            </div>
        `;
        return;
    }

    metas.forEach(meta => {

        const percentual = meta.valorObjetivo > 0
            ? Math.min(100, (meta.valorAtual / meta.valorObjetivo) * 100)
            : 0;

        const card = document.createElement("div");
        card.className = "meta meta-clicavel";
        tornarClicavel(card, `metas.html?meta=${encodeURIComponent(meta.id)}`);

        card.innerHTML = `
            <div class="meta-topo">
                <span>${meta.emoji} ${meta.nome}</span>
                <span>${percentual.toFixed(0)}%</span>
            </div>
            <div class="barra">
                <div class="progresso" style="width:${percentual}%"></div>
            </div>
        `;

        listaMetasDash.appendChild(card);
    });
}

renderizarMetasDashboard();

// ---------------- ÚLTIMAS MOVIMENTAÇÕES ----------------

function renderizarUltimasMovimentacoes() {

    const container = document.getElementById("ultimasMovimentacoes");

    // A ordem é definida pela data informada, não pela ordem de cadastro.
    // Em caso de empate, usa o ID para manter os lançamentos mais recentes primeiro.
    const ultimas = [...movimentacoes]
        .sort((a, b) => {
            const dataA = a.data || "";
            const dataB = b.data || "";
            return dataB.localeCompare(dataA) || Number(b.id) - Number(a.id);
        })
        .slice(0, 5);

    if (ultimas.length === 0) {
        container.innerHTML = `
            <p class="sem-movimentacoes">
                Nenhuma movimentação cadastrada.
            </p>
        `;
        return;
    }

    container.innerHTML = "";

    ultimas.forEach(mov => {

        let classe = "";
        let sinal = "";
        let textoNatureza = "";

        if (mov.natureza === "Transferência") {
            classe = mov.tipo === "Entrada" ? "entrada" : "despesa";
            sinal = mov.metaId ? "🎯" : (mov.tipo === "Entrada" ? "⬇️" : "⬆️");
            textoNatureza = mov.metaId
                ? "Retirada da meta"
                : (mov.tipo === "Entrada" ? "Transferência recebida" : "Transferência enviada");
        } else if (mov.natureza === NATUREZA_EMPRESTIMO) {
            classe = mov.tipo === "Entrada" ? "entrada" : "despesa";
            sinal = "🤝";
            textoNatureza = mov.direcao === "recebido" || mov.tipo === "Entrada"
                ? "Empréstimo recebido"
                : "Empréstimo concedido";
        } else if (mov.natureza === NATUREZA_DEVOLUCAO) {
            classe = mov.tipo === "Entrada" ? "entrada" : "despesa";
            sinal = "💵";
            textoNatureza = mov.tipo === "Entrada" ? "Devolução recebida" : "Pagamento de empréstimo";
        } else if (ehDividaPerdoada(mov)) {
            classe = "despesa";
            sinal = "🙏";
            textoNatureza = "Dívida perdoada";
        } else if (mov.natureza === NATUREZA_PERDAO) {
            classe = "despesa";
            sinal = "🙏";
            textoNatureza = "Empréstimo perdoado";
        } else if (mov.natureza === "RendimentoMeta") {
            classe = "meta-aporte-cor";
            sinal = "🌱";
            textoNatureza = "Rendimento da meta";
        } else if (mov.natureza === "Meta") {
            const ehCaixinha = /^Caixinha: /.test(mov.categoria || "");
            classe = "meta-aporte-cor";
            sinal = ehCaixinha ? "📦" : "🎯";
            textoNatureza = ehCaixinha ? "Guardado na caixinha" : "Aporte na meta";
        } else if (mov.natureza === "Resgate") {
            classe = "entrada";
            sinal = "🏧";
            textoNatureza = "Retirada da Reserva";
        } else if (mov.tipo === "Entrada") {
            classe = "entrada";
            sinal = "+";
            textoNatureza = "Entrada";
        } else if (mov.natureza === "Despesa") {
            classe = "despesa";
            sinal = "-";
            textoNatureza = "Despesa";
        } else if (mov.natureza === "Reserva") {
            classe = "reserva";
            sinal = "🏦";
            textoNatureza = "Reserva";
        } else if (mov.natureza === "Rendimento") {
            classe = "reserva";
            sinal = "🌱";
            textoNatureza = "Rendimento da Reserva";
        } else {
            classe = "investimento";
            sinal = "📈";
            textoNatureza = "Investimento";
        }

        const card = document.createElement("div");
        card.className = "movimentacao";

        card.innerHTML = `
            <div class="info">
                <h3>${iconeMovimentacao(mov, categoriasSalvas, metasParaIcone)} ${mov.categoria}</h3>
                <p>${mov.descricao || "Sem descrição"}</p>
                <p>${mov.banco || "Direto na reserva"}</p>
                <p>${mov.data}</p>
                <p>${textoNatureza}</p>
            </div>
            <div class="valor ${classe}">
                ${sinal} ${moeda(mov.valor)}
            </div>
            <div class="acoesMov">
                <button class="btnEditar" data-id="${mov.id}" title="Editar">✏️</button>
                <button class="btnExcluir" data-id="${mov.id}" title="Excluir">🗑️</button>
            </div>
        `;

        tornarClicavel(card, `historico.html?mov=${encodeURIComponent(mov.id)}`);
        container.appendChild(card);
    });

    container.querySelectorAll(".btnEditar").forEach(btn => {
        btn.addEventListener("click", () => {
            window.location.href = `adicionar.html?id=${btn.dataset.id}`;
        });
    });

    container.querySelectorAll(".btnExcluir").forEach(btn => {
        btn.addEventListener("click", async () => {
            const confirmar = confirm("Tem certeza que deseja excluir essa movimentação?");
            if (!confirmar) return;

            const id = Number(btn.dataset.id);
            let todasMovimentacoes = JSON.parse(localStorage.getItem("movimentacoes")) || [];
            const movExcluida = todasMovimentacoes.find(mov => mov.id === id);

            // Excluir um empréstimo leva junto as devoluções e perdões dele.
            const idsExcluir = idsParaExcluir(movExcluida, todasMovimentacoes).map(String);

            if (idsExcluir.length > 1) {
                const ligados = idsExcluir.length - 1;
                if (!confirm(`Esse empréstimo tem ${ligados} devolução(ões)/perdão registrado(s). Eles também serão excluídos. Continuar?`)) return;
            }

            registrarDesfazer(localStorage, "Lançamento excluído");

            // Excluir aporte/retirada/rendimento de meta acerta o valor da meta.
            if (movExcluida && ["Transferência", "Meta", "RendimentoMeta"].includes(movExcluida.natureza)) {

                const metas = JSON.parse(localStorage.getItem("metas")) || [];

                let meta = movExcluida.metaId != null
                    ? metas.find(m => String(m.id) === String(movExcluida.metaId))
                    : null;

                if (!meta) {
                    const partes = /^(?:Retirada da meta|Retirada da caixinha|Meta|Caixinha|Rendimento da meta): (.+)$/.exec(movExcluida.categoria || "");
                    if (partes) meta = metas.find(m => m.nome === partes[1]);
                }

                if (meta) {
                    const sentido = ["Meta", "RendimentoMeta"].includes(movExcluida.natureza) ? -1 : 1;
                    meta.valorAtual = Math.round((Number(meta.valorAtual) + sentido * Number(movExcluida.valor)) * 100) / 100;
                    await localStorage.setItem("metas", JSON.stringify(metas));
                }
            }

            todasMovimentacoes = todasMovimentacoes.filter(mov => !idsExcluir.includes(String(mov.id)));

            // espera o Firestore confirmar antes de recarregar a página,
            // senão o reload cancela o salvamento no meio do caminho
            await localStorage.setItem("movimentacoes", JSON.stringify(todasMovimentacoes));

            // lembretes ligados ao lançamento (empréstimo, pagamento de lembrete)
            let lembretes = JSON.parse(localStorage.getItem("lembretes")) || [];
            lembretes = lembretes.filter(l => String(l.movimentacaoId) !== String(id));

            if (movExcluida && movExcluida.lembreteId != null) {
                const origem = lembretes.find(l => l.id === movExcluida.lembreteId);
                if (origem && origem.pagamentos && origem.pagamentos[movExcluida.lembreteChave]) {
                    delete origem.pagamentos[movExcluida.lembreteChave];
                }
            }

            await localStorage.setItem(
                "lembretes",
                JSON.stringify(sincronizarLembretesEmprestimo(todasMovimentacoes, lembretes))
            );

            window.location.reload();
        });
    });
}

renderizarUltimasMovimentacoes();

// ---------------- BOTÃO NOVA MOVIMENTAÇÃO ----------------

const botao = document.getElementById("novaMovimentacao");

if (botao) {

    botao.addEventListener("click", () => {

        window.location.href = "adicionar.html";

    });

}

// ======================================================================
// NOVOS RECURSOS DO DASHBOARD
// (Controles / Alertas inteligentes / Lembretes / Notificações)
//
// Tudo daqui pra baixo é código NOVO, adicionado sem alterar nenhum
// cálculo financeiro já existente acima (saldo, patrimônio, contas,
// metas, últimas movimentações). Só LÊ os mesmos dados (movimentacoes,
// orcamentos, metas, lembretes) que já estão salvos no Firestore através
// do "localStorage" simulado (criarArmazenamento), sem criar nenhum
// sistema de armazenamento paralelo.
// ======================================================================

// ---------------- HELPERS DE DATA (mesma lógica do calendario.js) ----------------

function formatarISODash(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
}

function paraDataLocalDash(dataISO) {
    const [ano, mes, dia] = dataISO.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
}

function primeiroDiaMesDash(data) {
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-01`;
}

function ultimoDiaMesDash(data) {
    const ultimo = new Date(data.getFullYear(), data.getMonth() + 1, 0);
    return formatarISODash(ultimo);
}

function diasNoMesDash(data) {
    return new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate();
}

// Diferença em dias, INCLUSIVA (mesma data = 1 dia).
function diferencaEmDiasDash(inicioISO, fimISO) {
    const inicio = paraDataLocalDash(inicioISO);
    const fim = paraDataLocalDash(fimISO);
    return Math.round((fim - inicio) / 86400000) + 1;
}

const hojeDash = new Date();
const hojeDashISO = formatarISODash(hojeDash);

// ---------------- "GASTO" (mesmo critério usado no resto do app:
// só Despesa conta como gasto — Resgate é entrada, ver dashboard.js
// linha ~63, e historico.js/relatorios.js, que usam a mesma regra) ----------------

function ehGastoDash(mov) {
    return mov.tipo !== "Entrada" && mov.natureza === "Despesa";
}

function movimentacoesGastoNoPeriodoDash(inicioISO, fimISO) {
    return movimentacoes.filter(mov =>
        ehGastoDash(mov) && mov.data && mov.data >= inicioISO && mov.data <= fimISO
    );
}

function totalGastoDash(lista) {
    return lista.reduce((soma, mov) => soma + Number(mov.valor), 0);
}

// ---------------- RESUMO "CONTROLES" (versão enxuta no dashboard —
// o controle completo, com filtros de período e detalhamento por
// categoria, agora mora em controles.html/controles.js) ----------------

function atualizarResumoGastoDashboard() {

    const inicioMes = primeiroDiaMesDash(hojeDash);
    const fimMes = ultimoDiaMesDash(hojeDash);

    const gastosMes = movimentacoesGastoNoPeriodoDash(inicioMes, fimMes);
    const totalMes = totalGastoDash(gastosMes);

    document.getElementById("gastoResumoValor").textContent = moeda(totalMes);

    // Meta de gastos definida separadamente para cada mês. Apenas leitura.
    let limitesMensais = {};
    try {
        const salvo = JSON.parse(localStorage.getItem("limitesGastoMensais"));
        if (salvo && typeof salvo === "object" && !Array.isArray(salvo)) limitesMensais = salvo;
    } catch (_) {}
    const chaveMesAtual = inicioMes.slice(0, 7);
    let limiteMes = Number(limitesMensais[chaveMesAtual]) || 0;
    if (!limiteMes) {
        try { limiteMes = Number(JSON.parse(localStorage.getItem("metaGastoMensal"))) || 0; } catch (_) {}
    }
    const resumoMeta = document.getElementById("gastoResumoMetaMensal");
    if (limiteMes > 0) {
        const restante = limiteMes - totalMes;
        resumoMeta.textContent = restante >= 0
            ? `Meta do mês: ${moeda(limiteMes)} · Restam ${moeda(restante)} para gastar.`
            : `Meta do mês: ${moeda(limiteMes)} · Você passou ${moeda(Math.abs(restante))} do limite.`;
    } else {
        resumoMeta.textContent = "Defina uma meta mensal em Controles para acompanhar quanto ainda pode gastar.";
    }

    // comparação com o mesmo trecho (até hoje) do mês anterior
    const mesAnt = new Date(hojeDash.getFullYear(), hojeDash.getMonth() - 1, 1);
    const inicioMesAnt = primeiroDiaMesDash(mesAnt);
    const diaEquivalenteAnt = Math.min(hojeDash.getDate(), diasNoMesDash(mesAnt));
    const fimMesAntEquivalente = formatarISODash(new Date(mesAnt.getFullYear(), mesAnt.getMonth(), diaEquivalenteAnt));

    const gastoMesAtualAteHoje = totalGastoDash(
        movimentacoesGastoNoPeriodoDash(inicioMes, hojeDashISO)
    );
    const gastoMesAnteriorEquivalente = totalGastoDash(
        movimentacoesGastoNoPeriodoDash(inicioMesAnt, fimMesAntEquivalente)
    );

    const elComparacao = document.getElementById("gastoResumoComparacao");

    if (gastoMesAnteriorEquivalente === 0) {
        elComparacao.textContent = gastoMesAtualAteHoje > 0
            ? "Sem dados do mês anterior para comparar."
            : "Sem dados suficientes para comparar ainda.";
    } else {
        const diferenca = gastoMesAtualAteHoje - gastoMesAnteriorEquivalente;
        const percentual = (diferenca / gastoMesAnteriorEquivalente) * 100;
        const subiu = diferenca > 0;
        const ficouIgual = diferenca === 0;

        elComparacao.textContent = ficouIgual
            ? "Igual ao mesmo período do mês anterior."
            : `${subiu ? "🔺" : "🔻"} ${Math.abs(percentual).toFixed(0)}% ${subiu ? "a mais" : "a menos"} que no mesmo período do mês anterior.`;
    }
}

// ======================================================================
// LEMBRETES (reaproveita a mesma lógica de ocorrência/pagamento do
// calendario.js — recorrente por dia do mês, com "pagamentos" por chave
// de ocorrência — só que aqui a gente só LÊ pra decidir o que mostrar).
// ======================================================================

function diaEfetivoLembreteDash(lembrete, ano, mesIndex) {
    return Math.min(lembrete.diaDoMes, new Date(ano, mesIndex + 1, 0).getDate());
}

function chaveOcorrenciaDash(lembrete, dataISO) {
    if (!lembrete.recorrente) return lembrete.data;
    const [ano, mes] = dataISO.split("-");
    return `${ano}-${mes}`;
}

function lembreteEstaPagoDash(lembrete, dataISO) {
    if (!lembrete.pagamentos) return false;
    return !!lembrete.pagamentos[chaveOcorrenciaDash(lembrete, dataISO)];
}

// Pra cada lembrete, acha a ocorrência relevante mais próxima: se a
// desse mês ainda não foi paga, é essa (mesmo que já tenha passado =
// atrasada). Se já foi paga, mostra a do próximo mês (só faz sentido
// pra recorrentes).
function proximaOcorrenciaLembreteDash(lembrete) {

    if (!lembrete.recorrente) {
        return { data: lembrete.data, pago: lembreteEstaPagoDash(lembrete, lembrete.data) };
    }

    const ano = hojeDash.getFullYear();
    const mes = hojeDash.getMonth();

    // Procura, a partir deste mês, a primeira ocorrência que já vale
    // (não é anterior ao início do lembrete) e ainda não foi paga.
    // Atrasada = deste mês, vencida e não paga.
    for (let i = 0; i < 24; i++) {

        const mesAlvo = new Date(ano, mes + i, 1);

        const dia = diaEfetivoLembreteDash(lembrete, mesAlvo.getFullYear(), mesAlvo.getMonth());
        const dataAlvo = formatarISODash(new Date(mesAlvo.getFullYear(), mesAlvo.getMonth(), dia));

        if (!ocorrenciaMensalValida(lembrete, dataAlvo)) continue;
        if (lembreteEstaPagoDash(lembrete, dataAlvo)) continue;

        return { data: dataAlvo, pago: false };
    }

    return { data: null, pago: true };
}

function prepararLembretesDashboard() {

    const lembretesUsuario = JSON.parse(localStorage.getItem("lembretes")) || [];

    const atrasados = [];
    const hojeLista = [];
    const proximos = [];

    lembretesUsuario.forEach(lembrete => {

        const ocorrencia = proximaOcorrenciaLembreteDash(lembrete);
        if (ocorrencia.pago || !ocorrencia.data) return;

        const item = { ...lembrete, dataOcorrencia: ocorrencia.data, valor: valorLembretePrevisaoDash(lembrete, ocorrencia.data) };

        if (ocorrencia.data < hojeDashISO) {
            atrasados.push(item);
        } else if (ocorrencia.data === hojeDashISO) {
            hojeLista.push(item);
        } else {
            proximos.push(item);
        }
    });

    atrasados.sort((a, b) => a.dataOcorrencia.localeCompare(b.dataOcorrencia));
    proximos.sort((a, b) => a.dataOcorrencia.localeCompare(b.dataOcorrencia));

    return { atrasados, hoje: hojeLista, proximos };
}

function formatarDataBrDash(dataISO) {
    if (!dataISO) return "";
    const [, mes, dia] = dataISO.split("-");
    return `${dia}/${mes}`;
}

function renderizarLembretesDashboard() {

    const { atrasados, hoje, proximos } = prepararLembretesDashboard();

    const combinados = [
        ...atrasados.map(l => ({ ...l, status: "atrasado" })),
        ...hoje.map(l => ({ ...l, status: "hoje" })),
        ...proximos.map(l => ({ ...l, status: "proximo" }))
    ].slice(0, 5);

    const container = document.getElementById("listaLembretesDashboard");
    container.innerHTML = "";

    if (combinados.length === 0) {
        container.innerHTML = `<p class="sem-lembretes-dash">Nenhum lembrete pendente. 🎉</p>`;
    } else {

        combinados.forEach(lembrete => {

            const card = document.createElement("div");
            card.className = `lembrete-dash ${lembrete.status}`;

            const rotuloData =
                lembrete.status === "hoje" ? "Hoje" :
                lembrete.status === "atrasado" ? `Atrasado · ${formatarDataBrDash(lembrete.dataOcorrencia)}` :
                formatarDataBrDash(lembrete.dataOcorrencia);

            card.innerHTML = `
                <div>
                    <h3 class="titulo-com-icone">${lembrete.categoria ? iconeCategoria(lembrete.categoria, categoriasSalvas, 24) : ""}<span>${tituloComParcela(lembrete, lembrete.dataOcorrencia)}</span></h3>
                    <p>${rotuloData}</p>
                </div>
                ${valorLembretePrevisaoDash(lembrete, lembrete.dataOcorrencia) ? `<strong>${moeda(valorLembretePrevisaoDash(lembrete, lembrete.dataOcorrencia))}</strong>` : ""}
            `;

            tornarClicavel(card, `calendario.html?data=${lembrete.dataOcorrencia}&lembrete=${encodeURIComponent(lembrete.id)}`);
            container.appendChild(card);
        });
    }

    return { atrasados, hoje, proximos };
}

// ======================================================================
// ALERTAS INTELIGENTES
// ======================================================================

function calcularAlertasDashboard(infoLembretes) {

    const alertas = [];

    // ---- orçamentos ativos hoje: estourado / perto do limite ----

    const orcamentos = JSON.parse(localStorage.getItem("orcamentos")) || [];

    orcamentos.forEach(orc => {

        if (!orc.dataInicio || !orc.dataFim) return;
        if (hojeDashISO < orc.dataInicio || hojeDashISO > orc.dataFim) return;
        if (!orc.limite || orc.limite <= 0) return;

        const gastoCategoria = totalGastoDash(
            movimentacoes.filter(mov =>
                ehGastoDash(mov) &&
                mov.categoria === orc.categoria &&
                mov.data >= orc.dataInicio &&
                mov.data <= orc.dataFim
            )
        );

        const percentual = (gastoCategoria / orc.limite) * 100;

        if (percentual >= 100) {
            alertas.push({
                prioridade: 1,
                icone: "🚨",
                destino: `orcamentos.html?orcamento=${encodeURIComponent(orc.id)}`,
                texto: `Orçamento de "${orc.categoria}" estourado: ${moeda(gastoCategoria)} de ${moeda(orc.limite)}.`
            });
        } else if (percentual >= 70) {
            alertas.push({
                prioridade: 3,
                icone: "⚠️",
                destino: `orcamentos.html?orcamento=${encodeURIComponent(orc.id)}`,
                texto: `Orçamento de "${orc.categoria}" já em ${percentual.toFixed(0)}% do limite.`
            });
        }
    });

    // ---- lembretes atrasados ----

    if (infoLembretes.atrasados.length > 0) {
        alertas.push({
            prioridade: 0,
            icone: "🔴",
            destino: `calendario.html?data=${infoLembretes.atrasados[0].dataOcorrencia}&lembrete=${encodeURIComponent(infoLembretes.atrasados[0].id)}`,
            texto: infoLembretes.atrasados.length === 1
                ? `1 lembrete atrasado: "${tituloComParcela(infoLembretes.atrasados[0], infoLembretes.atrasados[0].dataOcorrencia)}".`
                : `${infoLembretes.atrasados.length} lembretes atrasados.`
        });
    }

    // ---- contas/lembretes próximos (nos próximos 3 dias, incluindo hoje) ----

    const proximosPertoDeVencer = [
        ...infoLembretes.hoje,
        ...infoLembretes.proximos.filter(l => diferencaEmDiasDash(hojeDashISO, l.dataOcorrencia) <= 4)
    ];

    if (proximosPertoDeVencer.length > 0) {

        let textoAlertaLembrete;

        if (proximosPertoDeVencer.length === 1) {

            const diasParaVencer = diferencaEmDiasDash(hojeDashISO, proximosPertoDeVencer[0].dataOcorrencia) - 1;

            const rotuloPrazo = diasParaVencer <= 0
                ? "vence hoje"
                : diasParaVencer === 1
                    ? "vence em 1 dia"
                    : `vence em ${diasParaVencer} dias`;

            textoAlertaLembrete = `Lembrete "${tituloComParcela(proximosPertoDeVencer[0], proximosPertoDeVencer[0].dataOcorrencia)}" ${rotuloPrazo}.`;

        } else {
            textoAlertaLembrete = `${proximosPertoDeVencer.length} lembretes vencendo nos próximos dias.`;
        }

        alertas.push({
            prioridade: 2,
            icone: "🔔",
            destino: `calendario.html?data=${proximosPertoDeVencer[0].dataOcorrencia}&lembrete=${encodeURIComponent(proximosPertoDeVencer[0].id)}`,
            texto: textoAlertaLembrete
        });
    }

    // ---- gasto do mês (até hoje) vs mesmo período do mês anterior ----

    const inicioMesAtual = primeiroDiaMesDash(hojeDash);
    const gastoMesAtualAteHoje = totalGastoDash(
        movimentacoesGastoNoPeriodoDash(inicioMesAtual, hojeDashISO)
    );

    const mesAnt = new Date(hojeDash.getFullYear(), hojeDash.getMonth() - 1, 1);
    const inicioMesAnt = primeiroDiaMesDash(mesAnt);
    const diaEquivalenteAnt = Math.min(hojeDash.getDate(), diasNoMesDash(mesAnt));
    const fimMesAntEquivalente = formatarISODash(new Date(mesAnt.getFullYear(), mesAnt.getMonth(), diaEquivalenteAnt));

    const gastoMesAnteriorEquivalente = totalGastoDash(
        movimentacoesGastoNoPeriodoDash(inicioMesAnt, fimMesAntEquivalente)
    );

    // só alerta se já tiver dados suficientes dos dois períodos pra comparar
    if (gastoMesAnteriorEquivalente > 0 && gastoMesAtualAteHoje > gastoMesAnteriorEquivalente) {

        const percentualAumento =
            ((gastoMesAtualAteHoje - gastoMesAnteriorEquivalente) / gastoMesAnteriorEquivalente) * 100;

        alertas.push({
            prioridade: 4,
            icone: "📈",
            destino: "controles.html",
            texto: `Gastos desse mês (até hoje) já estão ${percentualAumento.toFixed(0)}% acima do mesmo período do mês passado.`
        });
    }

    // ---- metas perto de bater ----

    const metasUsuario = JSON.parse(localStorage.getItem("metas")) || [];

    metasUsuario.forEach(meta => {

        if (!meta.valorObjetivo || meta.valorObjetivo <= 0) return;

        const percentual = (meta.valorAtual / meta.valorObjetivo) * 100;

        if (percentual >= 90 && percentual < 100) {
            alertas.push({
                prioridade: 5,
                icone: "🎯",
                destino: `metas.html?meta=${encodeURIComponent(meta.id)}`,
                texto: `Meta "${meta.nome}" está quase lá: faltam ${moeda(meta.valorObjetivo - meta.valorAtual)}.`
            });
        }
    });

    alertas.sort((a, b) => a.prioridade - b.prioridade);

    // não exagera na quantidade: no máximo 4 alertas por vez
    return alertas.slice(0, 4);
}

function renderizarAlertasDashboard(infoLembretes) {

    const container = document.getElementById("listaAlertas");
    const alertas = calcularAlertasDashboard(infoLembretes);

    container.innerHTML = "";

    if (alertas.length === 0) {
        container.innerHTML = `
            <div class="alerta alerta-ok">
                <span>✓</span>
                <p>Tudo certo por enquanto.</p>
            </div>
        `;
        return;
    }

    alertas.forEach(alerta => {
        const el = document.createElement("div");
        el.className = "alerta";
        el.innerHTML = `<span>${alerta.icone}</span><p>${alerta.texto}</p>`;
        if (alerta.destino) tornarClicavel(el, alerta.destino);
        container.appendChild(el);
    });
}

// ======================================================================
// NOTIFICAÇÕES (PWA / Notification API)
//
// Usa a API nativa de notificações do navegador. Funciona com o app
// aberto (ou recém aberto, via Service Worker) — é uma notificação
// "local", disparada pelo próprio dispositivo, não um push vindo de um
// servidor. Pra notificação chegar com o app fechado seria necessário
// um serviço de push (ex: Firebase Cloud Messaging) rodando num
// back-end, o que esse projeto não tem hoje — por isso não foi
// simulado aqui.
// ======================================================================

function notificarLembretesPendentesDash(itens) {

    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    if (!itens || itens.length === 0) return;

    // Se os avisos agendados (push) estão ativos neste aparelho, é o servidor
    // que avisa no horário escolhido; aqui não repete a mesma notificação.
    if (window.localStorage.getItem("financas_push_ativo") === "1") return;

    // Chave só pra lembrar, NESSE aparelho, que já notificamos hoje.
    // Usa de propósito o localStorage REAL do navegador (window.localStorage)
    // em vez do "localStorage" simulado (que vai pro Firestore) — isso
    // não é dado financeiro, é só um controle local de UI, então não
    // deve sincronizar nem contar como alteração dos dados do usuário.
    const chaveHoje = `financas_notificado_${hojeDashISO}`;

    if (window.localStorage.getItem(chaveHoje)) return;

    itens.slice(0, 5).forEach(lembrete => {

        const atrasado = lembrete.dataOcorrencia < hojeDashISO;

        const valorOcorrencia = valorLembretePrevisaoDash(lembrete, lembrete.dataOcorrencia);

        const corpo = valorOcorrencia
            ? `${moeda(valorOcorrencia)} — ${atrasado ? "atrasado" : "vence hoje"}`
            : (atrasado ? "Atrasado" : "Vence hoje");

        const opcoes = {
            body: corpo,
            icon: "../img/icons/icon-192.png",
            badge: "../img/icons/icon-192.png",
            tag: `lembrete-${lembrete.id}`
        };

        if (navigator.serviceWorker && navigator.serviceWorker.ready) {
            navigator.serviceWorker.ready
                .then(registro => registro.showNotification(tituloComParcela(lembrete, lembrete.dataOcorrencia), opcoes))
                .catch(() => {});
        } else if (typeof Notification === "function") {
            new Notification(tituloComParcela(lembrete, lembrete.dataOcorrencia), opcoes);
        }
    });

    window.localStorage.setItem(chaveHoje, "1");
}

function atualizarStatusNotificacoesDash() {

    const bloco = document.getElementById("blocoNotificacoes");
    const botao = document.getElementById("btnAtivarNotificacoes");
    const status = document.getElementById("statusNotificacoes");

    if (!bloco || !botao || !status) return;

    if (!("Notification" in window)) {
        bloco.style.display = "none";
        return;
    }

    if (Notification.permission === "granted") {
        botao.style.display = "none";
        status.textContent = "🔔 Notificações ativadas neste aparelho.";
        status.style.display = "block";
    } else if (Notification.permission === "denied") {
        botao.style.display = "none";
        status.textContent = "🔕 Notificações bloqueadas nas configurações do navegador.";
        status.style.display = "block";
    } else {
        botao.style.display = "inline-block";
        status.style.display = "none";
    }
}

const botaoAtivarNotificacoesDash = document.getElementById("btnAtivarNotificacoes");

if (botaoAtivarNotificacoesDash) {

    botaoAtivarNotificacoesDash.addEventListener("click", async () => {

        try {
            await Notification.requestPermission();
        } catch (erro) {
            console.error("Erro ao pedir permissão de notificação:", erro);
        }

        atualizarStatusNotificacoesDash();

        const { atrasados, hoje } = prepararLembretesDashboard();
        notificarLembretesPendentesDash([...atrasados, ...hoje]);
    });
}

// ---------------- PREVISÃO DO SALDO ATÉ O FIM DO MÊS ----------------
// Calcula uma projeção somente para exibição. Não grava nem altera
// movimentações, lembretes, metas, bancos ou qualquer dado do usuário.

// Regra única do valor por mês (valor do mês > reajuste mais recente > valor base),
// a mesma usada nos avisos agendados: vive em notificacoes-core.js.
function valorLembretePrevisaoDash(lembrete, dataISO) {
    return valorDoLembreteNaOcorrencia(lembrete, dataISO);
}

function efeitoCaixaMovDash(mov) {
    // Mesmas regras do cálculo do Saldo Disponível (atualizarResumo),
    // para a previsão partir exatamente do saldo que aparece no topo.
    const valor = Number(mov.valor) || 0;

    if (ehMovEmprestimo(mov)) {
        // Perdão não mexe em nenhuma conta.
        if (mov.natureza === NATUREZA_PERDAO) return 0;
        return mov.tipo === "Entrada" ? valor : -valor;
    }
    if (mov.natureza === "Transferência") return mov.tipo === "Entrada" ? valor : -valor;
    if (mov.natureza === "Rendimento" || mov.natureza === "RendimentoMeta") return 0;
    if (mov.natureza === "Resgate") return valor;
    if (mov.tipo === "Entrada") return valor;

    switch (mov.natureza) {
        case "Despesa":
        case "Reserva":
        case "Investimento":
        case "Meta":
            return -valor;
        default:
            return 0;
    }
}

function renderizarPrevisaoFinanceiraDash(inicioPersonalizado = "", fimPersonalizado = "") {
    const hoje = new Date();
    const hojeISO = formatarISODash(hoje);
    // Sem filtro: de hoje até o fim do mês. Com filtro: "De" = data base do saldo,
    // "Até" = fim da projeção.
    const baseISO = inicioPersonalizado || hojeISO;
    const fimMesISO = fimPersonalizado || ultimoDiaMesDash(hoje);
    const personalizada = Boolean(inicioPersonalizado || fimPersonalizado);
    let saldoAtual = 0;
    let entradasMovFuturas = 0;
    let saidasMovFuturas = 0;

    movimentacoes.forEach(mov => {
        const data = mov.data || "";
        if (!data || data <= baseISO) {
            saldoAtual += efeitoCaixaMovDash(mov);
        } else if (data <= fimMesISO) {
            const efeito = efeitoCaixaMovDash(mov);
            if (efeito >= 0) entradasMovFuturas += efeito;
            else saidasMovFuturas += Math.abs(efeito);
        }
    });

    const lembretes = JSON.parse(localStorage.getItem("lembretes")) || [];
    let entradasPrevistas = 0;
    let saidasPrevistas = 0;

    for (let data = paraDataLocalDash(baseISO);
         formatarISODash(data) <= fimMesISO; data.setDate(data.getDate() + 1)) {
        const dataISO = formatarISODash(data);
        const ano = data.getFullYear();
        const mesIndex = data.getMonth();
        const dia = data.getDate();

        lembretes.forEach(lembrete => {
            let ocorre = false;
            if (lembrete.recorrente) {
                const diaEfetivo = Math.min(Number(lembrete.diaDoMes) || 1, diasNoMesDash(data));
                ocorre = diaEfetivo === dia && ocorrenciaMensalValida(lembrete, dataISO);
            } else {
                ocorre = lembrete.data === dataISO;
            }
            if (!ocorre || lembreteEstaPagoDash(lembrete, dataISO)) return;

            const valor = valorLembretePrevisaoDash(lembrete, dataISO);
            if (lembrete.tipoLembrete === "receber") entradasPrevistas += valor;
            else saidasPrevistas += valor;
        });
    }

    // Movimentações futuras já lançadas entram na projeção também.
    // O lembrete correspondente, se pago/registrado, é ignorado acima.
    const totalEntradasPrevistas = entradasPrevistas + entradasMovFuturas;
    const totalSaidasPrevistas = saidasPrevistas + saidasMovFuturas;
    const saldoFinal = saldoAtual + totalEntradasPrevistas - totalSaidasPrevistas;
    document.getElementById("previsaoSaldoAtual").textContent = moeda(saldoAtual);
    document.getElementById("previsaoEntradas").textContent = moeda(totalEntradasPrevistas);
    document.getElementById("previsaoSaidas").textContent = moeda(totalSaidasPrevistas);
    const elSaldoFinal = document.getElementById("previsaoSaldoFinal");
    elSaldoFinal.textContent = moeda(saldoFinal);
    elSaldoFinal.classList.toggle("negativo", Math.round(saldoFinal * 100) < 0);
    const brData = iso => paraDataLocalDash(iso).toLocaleDateString("pt-BR");
    document.getElementById("previsaoTitulo").textContent = personalizada
        ? `Saldo estimado em ${brData(fimMesISO)}`
        : "Saldo estimado no fim do mês";
    document.getElementById("previsaoRotuloSaldo").textContent =
        baseISO === hojeISO ? "Saldo atual" : `Saldo em ${brData(baseISO)}`;
    document.getElementById("previsaoMesRotulo").textContent = personalizada
        ? `Período: ${brData(baseISO)} a ${brData(fimMesISO)}`
        : `Estimativa para ${hoje.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}`;
    document.getElementById("previsaoNota").textContent = personalizada
        ? "Inclui o saldo das movimentações até a data inicial, lançamentos e lembretes pendentes dentro do período escolhido. É uma estimativa; lembretes sem valor e gastos não cadastrados não entram."
        : "Inclui saldo das movimentações até hoje, lançamentos futuros e lembretes pendentes até o último dia do mês. É uma estimativa; lembretes sem valor e gastos não cadastrados não entram.";
}

// ---- Filtro de datas da previsão (botão de calendário) ----
const previsaoFiltro = document.getElementById("previsaoFiltro");
const previsaoInicio = document.getElementById("previsaoInicio");
const previsaoFim = document.getElementById("previsaoFim");
const btnPrevisaoCalendario = document.getElementById("btnPrevisaoCalendario");

btnPrevisaoCalendario.addEventListener("click", () => {
    const abrir = previsaoFiltro.hidden;
    previsaoFiltro.hidden = !abrir;
    btnPrevisaoCalendario.setAttribute("aria-expanded", String(abrir));
});

function aplicarFiltroPrevisao() {
    if (previsaoInicio.value && previsaoFim.value && previsaoInicio.value > previsaoFim.value) {
        alert("A data inicial não pode ser depois da data final.");
        return;
    }
    renderizarPrevisaoFinanceiraDash(previsaoInicio.value, previsaoFim.value);
}

document.getElementById("btnPrevisaoFiltrar").addEventListener("click", aplicarFiltroPrevisao);
document.getElementById("btnPrevisaoMes").addEventListener("click", () => {
    const agora = new Date();
    previsaoInicio.value = formatarISODash(new Date(agora.getFullYear(), agora.getMonth(), 1));
    previsaoFim.value = ultimoDiaMesDash(agora);
    aplicarFiltroPrevisao();
});
document.getElementById("btnPrevisaoLimpar").addEventListener("click", () => {
    previsaoInicio.value = "";
    previsaoFim.value = "";
    renderizarPrevisaoFinanceiraDash("", "");
});

// Ícones de calendário (mesmo design dos ícones de categoria)
document.querySelectorAll("[data-icone-calendario]").forEach(el => {
    el.outerHTML = iconeCalendarioHTML(Number(el.dataset.iconeCalendario) || 32);
});

// ======================================================================
// INICIALIZAÇÃO DOS NOVOS RECURSOS
// ======================================================================

atualizarResumoGastoDashboard();
renderizarPrevisaoFinanceiraDash();

const infoLembretesDashboard = renderizarLembretesDashboard();
renderizarAlertasDashboard(infoLembretesDashboard);

atualizarStatusNotificacoesDash();
notificarLembretesPendentesDash([...infoLembretesDashboard.atrasados, ...infoLembretesDashboard.hoje]);

// Avisos agendados (push): mantém a inscrição deste aparelho em dia.
// Só age se o usuário já ativou na tela Notificações; falhas são ignoradas.
import("./notificacoes-push.js")
    .then(modulo => modulo.renovarSeNecessario(usuarioLogado.uid, dadosUsuario))
    .catch(() => {});


// ======================================================================
// GASTO RÁPIDO (botão +)
// Saída em poucos toques: valor, categoria e conta. Lembra a última
// categoria e conta usadas neste aparelho. Entradas, outra data e
// empréstimos continuam na tela "Adicionar" (link "Mais opções").
// ======================================================================

(function iniciarGastoRapido() {

    const btnRapido = document.getElementById("btnRapido");
    const sheetRapido = document.getElementById("sheetRapido");
    const overlayRapido = document.getElementById("overlayRapido");

    if (!btnRapido || !sheetRapido) return;

    const formRapido = document.getElementById("formRapido");
    const campoValor = document.getElementById("rapidoValor");
    const campoCategoria = document.getElementById("rapidoCategoria");
    const campoBanco = document.getElementById("rapidoBanco");
    const campoDescricao = document.getElementById("rapidoDescricao");
    const caixaErro = document.getElementById("rapidoErro");
    const botaoSalvar = document.getElementById("rapidoSalvar");

    // Aceita o valor do jeito brasileiro: "12,50", "1.234,56", "12.5", "R$ 12,50".
    // (O campo é de texto porque o campo numérico do navegador recusa a vírgula
    // em muitos aparelhos.)
    function lerValorBR(texto) {

        let t = String(texto || "").replace(/R\$|\s/g, "");

        if (!t) return NaN;

        if (t.includes(",")) {
            // vírgula é o decimal; pontos são separador de milhar
            t = t.replace(/\./g, "").replace(",", ".");
        } else if ((t.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(t)) {
            // "1.234" ou "1.234.567" sem vírgula: pontos de milhar
            t = t.replace(/\./g, "");
        }

        if (!/^\d+(\.\d+)?$/.test(t)) return NaN;

        return Math.round(Number(t) * 100) / 100;
    }

    // deixa digitar só números, vírgula e ponto
    campoValor.addEventListener("input", () => {
        campoValor.value = campoValor.value.replace(/[^\d.,]/g, "");
    });

    const CHAVE_ULTIMA_CATEGORIA = "gastoRapido.categoria";
    const CHAVE_ULTIMO_BANCO = "gastoRapido.banco";

    // preferência só deste aparelho (não vai pro Firestore)
    function lerPreferencia(chave) {
        try { return window.localStorage.getItem(chave) || ""; } catch { return ""; }
    }

    function guardarPreferencia(chave, valor) {
        try { window.localStorage.setItem(chave, valor); } catch { /* sem armazenamento: tudo bem */ }
    }

    function semAcento(texto) {
        return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    function categoriasDeGasto() {

        const lista = Array.isArray(categoriasSalvas.saida) ? categoriasSalvas.saida : [];

        // "Retirada da Reserva" não é gasto, e "Empréstimo" precisa de
        // nome e data de quem vai pagar (só na tela completa).
        return lista.filter(c =>
            c && c.nome && c.natureza !== "Resgate" && c.natureza !== "Meta" && c.natureza !== "Empréstimo" && !semAcento(c.nome).includes("emprestimo")
        );
    }

    function listaDeBancos() {

        const salvos = JSON.parse(localStorage.getItem("bancos"));

        if (Array.isArray(salvos) && salvos.length > 0) return salvos;

        return [
            { nome: "Nubank", emoji: "🟣" },
            { nome: "Inter", emoji: "🟠" },
            { nome: "Mercado Pago", emoji: "⚫" },
            { nome: "Dinheiro", emoji: "🟢" }
        ];
    }

    function preencherSelect(select, itens, selecionado) {

        select.innerHTML = "";

        itens.forEach(item => {
            const opcao = document.createElement("option");
            opcao.value = item.valor;
            opcao.textContent = item.rotulo;
            select.appendChild(opcao);
        });

        if (itens.some(item => item.valor === selecionado)) {
            select.value = selecionado;
        }
    }

    function montarOpcoes() {

        const categorias = categoriasDeGasto();

        preencherSelect(
            campoCategoria,
            categorias.map(c => ({ valor: c.nome, rotulo: `${iconeCategoriaTexto(c.nome, categoriasSalvas)} ${c.nome}` })),
            lerPreferencia(CHAVE_ULTIMA_CATEGORIA)
        );

        preencherSelect(
            campoBanco,
            listaDeBancos().map(b => ({ valor: b.nome, rotulo: `${b.emoji || ""} ${b.nome}`.trim() })),
            lerPreferencia(CHAVE_ULTIMO_BANCO)
        );
    }

    function mostrarErro(texto) {
        caixaErro.textContent = texto;
        caixaErro.style.display = texto ? "block" : "none";
    }

    function abrir() {

        montarOpcoes();
        mostrarErro("");

        formRapido.reset();
        // reset limpa a seleção: aplica de novo as últimas escolhas
        montarOpcoes();

        sheetRapido.classList.add("aberto");
        overlayRapido.classList.add("aberto");
        sheetRapido.setAttribute("aria-hidden", "false");

        setTimeout(() => campoValor.focus(), 250);
    }

    function fechar() {
        sheetRapido.classList.remove("aberto");
        overlayRapido.classList.remove("aberto");
        sheetRapido.setAttribute("aria-hidden", "true");
    }

    btnRapido.addEventListener("click", abrir);
    overlayRapido.addEventListener("click", fechar);
    document.getElementById("fecharRapido").addEventListener("click", fechar);

    formRapido.addEventListener("submit", async evento => {

        evento.preventDefault();

        const valor = lerValorBR(campoValor.value);

        if (!(valor > 0)) {
            mostrarErro("Digite o valor do gasto, por exemplo 12,50.");
            return;
        }

        if (!campoCategoria.value) {
            mostrarErro("Escolha uma categoria. Se ainda não tem, crie em Categorias.");
            return;
        }

        if (!campoBanco.value) {
            mostrarErro("Escolha de qual conta saiu o dinheiro.");
            return;
        }

        const categoriaEscolhida = categoriasDeGasto().find(c => c.nome === campoCategoria.value);

        botaoSalvar.disabled = true;

        const lista = JSON.parse(localStorage.getItem("movimentacoes")) || [];

        lista.push({
            id: Date.now(),
            tipo: "Saída",
            natureza: categoriaEscolhida ? categoriaEscolhida.natureza : "Despesa",
            banco: campoBanco.value,
            categoria: campoCategoria.value,
            valor,
            data: new Date().toLocaleDateString("en-CA"),
            descricao: campoDescricao.value.trim()
        });

        // espera o Firestore confirmar antes de recarregar, senão o
        // recarregamento cancela o salvamento no meio
        await localStorage.setItem("movimentacoes", JSON.stringify(lista));

        guardarPreferencia(CHAVE_ULTIMA_CATEGORIA, campoCategoria.value);
        guardarPreferencia(CHAVE_ULTIMO_BANCO, campoBanco.value);

        window.location.reload();
    });

})();

// Cartões do "resumo completo": levam para a página relacionada.
[
    [".dash-resumo-completo .card.entrada", "historico.html"],
    [".dash-resumo-completo .card.despesa", "historico.html"],
    [".dash-resumo-completo .card.reserva", "historico.html"],
    [".dash-resumo-completo .card.investimento", "historico.html"],
    [".dash-resumo-completo .card.meta-card:not(.caixinha-card)", "metas.html"],
    [".dash-resumo-completo .card.caixinha-card", "caixinhas.html"]
].forEach(([seletor, destino]) => {
    const cartao = document.querySelector(seletor);
    if (cartao) tornarClicavel(cartao, destino);
});
