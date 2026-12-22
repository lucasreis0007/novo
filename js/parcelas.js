import { registrarDesfazer, retomarDesfazer } from "./desfazer.js";
import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados, criarArmazenamento, sair } from "./utils.js";
import {
    mesDaPrimeiraParcela,
    mesDaUltimaParcela,
    totalAteMes,
    arredondar,
    camposDoLembrete,
    ehParcelado,
    resumoDaCompra,
    maiorParcelaPaga,
    rotuloParcela
} from "./parcelas-core.js";

const usuarioLogado = await protegerPagina();
const dadosUsuario = await carregarDados(usuarioLogado.uid);
const localStorage = criarArmazenamento(dadosUsuario, usuarioLogado.uid);
retomarDesfazer(localStorage);
window.sair = sair;

// ---------------- ELEMENTOS ----------------

const formParcela = document.getElementById("formParcela");
const tituloForm = document.getElementById("tituloForm");

const nomeInput = document.getElementById("nome");
const categoriaSelect = document.getElementById("categoria");
const dataCompraInput = document.getElementById("dataCompra");
const cartaoInput = document.getElementById("cartao");
const bancoSelect = document.getElementById("banco");
const diaVencimentoInput = document.getElementById("diaVencimento");
const primeiroMesInput = document.getElementById("primeiroMes");
const dicaPrimeiroMes = document.getElementById("dicaPrimeiroMes");
const alternadorValor = document.getElementById("alternadorValor");
const rotuloValor = document.getElementById("rotuloValor");
const valorInput = document.getElementById("valor");
const quantidadeInput = document.getElementById("quantidade");
const ultimoMesInput = document.getElementById("ultimoMes");
const resumoForm = document.getElementById("resumoForm");
const temEntradaInput = document.getElementById("temEntrada");
const blocoEntrada = document.getElementById("blocoEntrada");
const entradaValorInput = document.getElementById("entradaValor");
const entradaBancoSelect = document.getElementById("entradaBanco");
const entradaLancarInput = document.getElementById("entradaLancar");

const btnSalvar = document.getElementById("btnSalvar");
const btnCancelarEdicao = document.getElementById("btnCancelarEdicao");
const listaCompras = document.getElementById("listaCompras");

let modoValor = "parcela";          // "parcela" ou "total"
let compraEditandoId = null;
let primeiroMesManual = false;      // true quando a pessoa escolheu o mês na mão
let parcelasPagasNaEdicao = 0;

// ---------------- FORMATAÇÃO ----------------

function escapar(texto) {
    return String(texto == null ? "" : texto)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function dataBr(iso) {
    if (!iso) return "";
    const [ano, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${ano}`;
}

function hojeISO() {
    const h = new Date();
    return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
}

// ---------------- DADOS ----------------

function carregarLembretes() {
    return JSON.parse(localStorage.getItem("lembretes")) || [];
}

function salvarLembretes(lista) {
    return localStorage.setItem("lembretes", JSON.stringify(lista));
}

function carregarBancos() {
    return JSON.parse(localStorage.getItem("bancos")) || [];
}

// Mesmas categorias de saída que o Calendário oferece para um lembrete
// (sem reserva, meta e empréstimo, que têm tela própria).
function categoriasDeSaida() {

    const salvas = JSON.parse(localStorage.getItem("categorias"));
    const saida = salvas && Array.isArray(salvas.saida) ? salvas.saida : [];

    const nomes = saida
        .filter(c => c && typeof c === "object"
            ? c.natureza !== "Resgate" && c.natureza !== "Meta" && c.natureza !== "Empréstimo"
            : true)
        .map(c => (typeof c === "string" ? c : c.nome))
        .filter(Boolean);

    return nomes.length > 0 ? nomes : ["Alimentação", "Mercado", "Lazer", "Casa", "Outros"];
}

// Só para comodidade: lembra cartão, conta e dias da última compra neste
// aparelho. Não é dado financeiro, por isso usa o localStorage de verdade
// do navegador (window.localStorage) e não o do Firestore.
const CHAVE_PREFERENCIAS = "financas_parcelas_preferencias";

function lerPreferencias() {
    try {
        return JSON.parse(window.localStorage.getItem(CHAVE_PREFERENCIAS)) || {};
    } catch (erro) {
        return {};
    }
}

function guardarPreferencias(dados) {
    try {
        window.localStorage.setItem(CHAVE_PREFERENCIAS, JSON.stringify({
            cartao: dados.cartao,
            banco: dados.banco,
            diaVencimento: dados.diaVencimento
        }));
    } catch (erro) { /* sem problema se não der */ }
}

// ---------------- CAMPOS DO FORMULÁRIO ----------------

function popularCategorias(selecionada) {

    const nomes = categoriasDeSaida();

    if (selecionada && !nomes.includes(selecionada)) nomes.push(selecionada);

    categoriaSelect.innerHTML = '<option value="">Selecione</option>' +
        nomes.map(n => `<option value="${escapar(n)}">${escapar(n)}</option>`).join("");

    categoriaSelect.value = selecionada || "";
}

function popularBancos(selecionado, select = bancoSelect) {

    const bancos = carregarBancos();

    if (bancos.length === 0) {
        select.innerHTML = '<option value="">Cadastre uma conta em Bancos</option>';
        return;
    }

    select.innerHTML = '<option value="">Selecione</option>' +
        bancos.map(b => `<option value="${escapar(b.nome)}">${escapar(b.emoji || "")} ${escapar(b.nome)}</option>`).join("");

    select.value = bancos.some(b => b.nome === selecionado) ? selecionado : "";
}

// Entrada: só aparece o bloco quando a pessoa marca "Teve entrada".
function valorDaEntrada() {
    return temEntradaInput.checked ? arredondar(Number(entradaValorInput.value) || 0) : 0;
}

function atualizarBlocoEntrada() {

    blocoEntrada.style.display = temEntradaInput.checked ? "block" : "none";

    // primeira vez que abre: sugere a mesma conta que paga a fatura
    if (temEntradaInput.checked && !entradaBancoSelect.value && bancoSelect.value) {
        entradaBancoSelect.value = bancoSelect.value;
    }

    atualizarResumo();
}

temEntradaInput.addEventListener("change", () => {
    atualizarBlocoEntrada();
    definirModoValor(modoValor);
});

[entradaValorInput, entradaBancoSelect, entradaLancarInput].forEach(campo => {
    campo.addEventListener("input", atualizarResumo);
});

function definirModoValor(modo) {

    modoValor = modo;

    alternadorValor.querySelectorAll("button").forEach(botao => {
        botao.classList.toggle("ativo", botao.dataset.modo === modo);
    });

    rotuloValor.textContent = modo === "parcela"
        ? "Valor de cada parcela (R$)"
        : (temEntradaInput.checked ? "Valor total da compra, com a entrada (R$)" : "Valor total da compra (R$)");

    atualizarResumo();
}

alternadorValor.querySelectorAll("button").forEach(botao => {
    botao.addEventListener("click", () => {

        const novo = botao.dataset.modo;
        if (novo === modoValor) return;

        // converte o número digitado para o outro modo, pra não perder a conta
        const valor = Number(valorInput.value);
        const quantidade = Number(quantidadeInput.value);

        if (valor > 0 && quantidade >= 2) {
            const entrada = valorDaEntrada();

            valorInput.value = novo === "total"
                ? arredondar(valor * quantidade + entrada)
                : arredondar(Math.max(valor - entrada, 0) / quantidade);
        }

        definirModoValor(novo);
    });
});

// ---------------- 1ª PARCELA, ÚLTIMA PARCELA, RESUMO ----------------

function sugerirPrimeiroMes() {

    if (primeiroMesManual || primeiroMesInput.disabled) return;

    const mes = mesDaPrimeiraParcela(
        dataCompraInput.value,
        diaVencimentoInput.value
    );

    if (mes) primeiroMesInput.value = mes;
}

function sincronizarUltimoMes() {

    const quantidade = Number(quantidadeInput.value);

    ultimoMesInput.value = primeiroMesInput.value && quantidade >= 1
        ? mesDaUltimaParcela(primeiroMesInput.value, quantidade)
        : "";
}

function atualizarDica() {

    const partes = [];

    if (parcelasPagasNaEdicao > 0) {
        partes.push(`Já tem ${parcelasPagasNaEdicao} parcela(s) paga(s): a data da compra e a 1ª parcela não mudam.`);
    } else if (primeiroMesInput.value) {
        partes.push(primeiroMesManual
            ? "Mês escolhido por você."
            : "Sugestão aproximada pela data da compra e pelo vencimento. Confira sua fatura e ajuste o mês, se necessário.");
    }

    dicaPrimeiroMes.textContent = partes.join(" ");
}

// Lê o formulário. Devolve null (e o motivo em "erro") se algo não estiver certo.
function lerFormulario() {

    const nome = nomeInput.value.trim();
    const valor = Number(valorInput.value);
    const total = Number(quantidadeInput.value);
    const diaVencimento = Number(diaVencimentoInput.value);

    const resultado = { erro: "", dados: null };

    const diaOk = d => Number.isInteger(d) && d >= 1 && d <= 31;

    if (!nome) { resultado.erro = "Diga o que você comprou."; return resultado; }
    if (!categoriaSelect.value) { resultado.erro = "Escolha a categoria."; return resultado; }
    if (!dataCompraInput.value) { resultado.erro = "Escolha a data da compra."; return resultado; }
    if (!bancoSelect.value) { resultado.erro = "Escolha a conta que paga a fatura."; return resultado; }
    if (!diaOk(diaVencimento)) { resultado.erro = "O dia de vencimento precisa estar entre 1 e 31."; return resultado; }
    if (!primeiroMesInput.value) { resultado.erro = "Escolha o mês da 1ª parcela."; return resultado; }
    if (!(valor > 0)) { resultado.erro = "Digite um valor maior que zero."; return resultado; }

    if (!Number.isInteger(total) || total < 2 || total > 60) {
        resultado.erro = "O número de parcelas precisa estar entre 2 e 60.";
        return resultado;
    }

    const minimo = Math.max(2, parcelasPagasNaEdicao ? maiorParcelaPagaEdicao() : 0);

    if (total < minimo) {
        resultado.erro = `Já existe a parcela ${minimo} paga, então a compra não pode ter menos que ${minimo} parcelas.`;
        return resultado;
    }

    const entrada = valorDaEntrada();

    if (temEntradaInput.checked) {
        if (!(entrada > 0)) { resultado.erro = "Digite o valor da entrada, ou desmarque \"Teve entrada\"."; return resultado; }
        if (entradaLancarInput.checked && !entradaBancoSelect.value) { resultado.erro = "Escolha a conta de onde saiu a entrada."; return resultado; }
    }

    let valorParcela;
    let valorTotal;

    if (modoValor === "parcela") {
        valorParcela = arredondar(valor);
        valorTotal = arredondar(valorParcela * total + entrada);
    } else {
        valorTotal = arredondar(valor);

        if (entrada >= valorTotal) {
            resultado.erro = "A entrada precisa ser menor que o total da compra.";
            return resultado;
        }

        valorParcela = arredondar((valorTotal - entrada) / total);
    }

    resultado.dados = {
        nome,
        categoria: categoriaSelect.value,
        dataCompra: dataCompraInput.value,
        cartao: cartaoInput.value.trim(),
        banco: bancoSelect.value,
        diaVencimento,
        primeiroMes: primeiroMesInput.value,
        valorParcela,
        valorTotal,
        total,
        entrada: {
            valor: entrada,
            banco: entradaBancoSelect.value,
            lancar: temEntradaInput.checked && entradaLancarInput.checked
        }
    };

    return resultado;
}

function maiorParcelaPagaEdicao() {

    const lembrete = carregarLembretes().find(l => l.id === compraEditandoId);

    return lembrete ? maiorParcelaPaga(lembrete) : 0;
}

function atualizarResumo() {

    const { dados } = lerFormulario();

    if (!dados) {
        resumoForm.style.display = "none";
        return;
    }

    const campos = camposDoLembrete(dados);

    const entradaValor = Number(dados.entrada.valor) || 0;
    const diferenca = Math.abs(dados.valorParcela * dados.total + entradaValor - dados.valorTotal) > 0.005;

    let html =
        (entradaValor > 0 ? `Entrada <strong>${moeda(entradaValor)}</strong> + ` : "") +
        `<strong>${dados.total}× ${moeda(dados.valorParcela)}</strong> = ${moeda(dados.valorTotal)}<br>` +
        `1ª parcela vence em <strong>${dataBr(campos.dataInicio)}</strong> · ` +
        `última em <strong>${dataBr(campos.dataFim)}</strong>`;

    if (diferenca) {
        html += `<br>A parcela foi arredondada: ${dados.total}× ${moeda(dados.valorParcela)} soma ${moeda(dados.valorParcela * dados.total)}${entradaValor > 0 ? " (fora a entrada)" : ""}.`;
    }

    resumoForm.className = "resumo";
    resumoForm.innerHTML = html;
    resumoForm.style.display = "block";
}

function atualizarTudo() {
    sincronizarUltimoMes();
    atualizarDica();
    atualizarResumo();
}

// Mudou a data da compra ou vencimento: atualiza a sugestão da 1ª parcela
[dataCompraInput, diaVencimentoInput].forEach(campo => {
    campo.addEventListener("input", () => {

        // Editando uma compra que já existe: só a data da compra refaz o mês
        // da 1ª parcela. Alterações no vencimento não mudam compras já editadas.
        if (compraEditandoId !== null && campo !== dataCompraInput) {
            atualizarTudo();
            return;
        }

        primeiroMesManual = false;
        sugerirPrimeiroMes();
        atualizarTudo();
    });
});

primeiroMesInput.addEventListener("input", () => {
    primeiroMesManual = true;
    atualizarTudo();
});

quantidadeInput.addEventListener("input", atualizarTudo);

// Mexeu no mês final: a quantidade de parcelas acompanha
ultimoMesInput.addEventListener("input", () => {

    if (!primeiroMesInput.value || !ultimoMesInput.value) return;

    const total = totalAteMes(primeiroMesInput.value, ultimoMesInput.value);

    quantidadeInput.value = total > 0 ? total : "";

    atualizarDica();
    atualizarResumo();
});

[nomeInput, categoriaSelect, cartaoInput, bancoSelect, valorInput].forEach(campo => {
    campo.addEventListener("input", atualizarResumo);
});

// ---------------- NOVA COMPRA / EDIÇÃO ----------------

function limparFormulario() {

    compraEditandoId = null;
    parcelasPagasNaEdicao = 0;
    primeiroMesManual = false;

    formParcela.reset();

    const preferencias = lerPreferencias();

    popularCategorias("");
    popularBancos(preferencias.banco);
    popularBancos("", entradaBancoSelect);
    temEntradaInput.checked = false;
    entradaLancarInput.checked = true;
    blocoEntrada.style.display = "none";

    dataCompraInput.value = hojeISO();
    dataCompraInput.disabled = false;
    primeiroMesInput.disabled = false;
    quantidadeInput.min = "2";

    cartaoInput.value = preferencias.cartao || "";
    diaVencimentoInput.value = preferencias.diaVencimento || "";

    definirModoValor("parcela");

    sugerirPrimeiroMes();
    atualizarTudo();

    tituloForm.textContent = "Nova compra parcelada";
    btnSalvar.textContent = "💾 Salvar compra";
    btnCancelarEdicao.style.display = "none";
}

function iniciarEdicao(lembrete) {

    const info = lembrete.parcelamento;

    compraEditandoId = lembrete.id;
    parcelasPagasNaEdicao = resumoDaCompra(lembrete).pagas;
    primeiroMesManual = true;

    popularCategorias(lembrete.categoria);
    popularBancos(lembrete.banco);

    const entradaSalva = info.entrada && Number(info.entrada.valor) > 0 ? info.entrada : null;

    popularBancos(entradaSalva ? entradaSalva.banco : "", entradaBancoSelect);
    temEntradaInput.checked = Boolean(entradaSalva);
    entradaValorInput.value = entradaSalva ? entradaSalva.valor : "";
    entradaLancarInput.checked = entradaSalva ? entradaSalva.movimentacaoId != null : true;
    blocoEntrada.style.display = entradaSalva ? "block" : "none";

    nomeInput.value = lembrete.titulo || "";
    dataCompraInput.value = info.dataCompra || hojeISO();
    cartaoInput.value = info.cartao || "";
    diaVencimentoInput.value = info.diaVencimento || lembrete.diaDoMes || "";
    primeiroMesInput.value = info.primeiroMes;
    quantidadeInput.value = info.total;
    valorInput.value = lembrete.valor;

    // com parcelas já pagas, o ponto de partida da compra fica travado
    const travar = parcelasPagasNaEdicao > 0;
    dataCompraInput.disabled = travar;
    primeiroMesInput.disabled = travar;
    quantidadeInput.min = String(Math.max(2, maiorParcelaPaga(lembrete)));

    definirModoValor("parcela");
    atualizarTudo();

    tituloForm.textContent = "Editar compra parcelada";
    btnSalvar.textContent = "💾 Salvar alterações";
    btnCancelarEdicao.style.display = "block";

    window.scrollTo({ top: 0, behavior: "smooth" });
}

btnCancelarEdicao.addEventListener("click", () => {
    limparFormulario();
});

formParcela.addEventListener("submit", async (evento) => {

    evento.preventDefault();

    const { dados, erro } = lerFormulario();

    if (!dados) {
        alert(erro);
        return;
    }

    const lembretes = carregarLembretes();

    let existente = null;

    if (compraEditandoId !== null) {

        existente = lembretes.find(l => l.id === compraEditandoId);

        if (!existente) {
            alert("Essa compra não existe mais.");
            limparFormulario();
            renderizarLista();
            return;
        }
    }

    const idLembrete = existente ? existente.id : Date.now();

    // ---- entrada: lança, atualiza ou remove a saída na conta ----
    const entradaAntiga = existente && existente.parcelamento ? existente.parcelamento.entrada : null;
    const idMovAntiga = entradaAntiga ? entradaAntiga.movimentacaoId : null;
    let movimentacoes = JSON.parse(localStorage.getItem("movimentacoes")) || [];
    let idMovEntrada = null;

    const movAntiga = idMovAntiga != null
        ? movimentacoes.find(m => String(m.id) === String(idMovAntiga))
        : null;

    if (dados.entrada.valor > 0 && dados.entrada.lancar) {

        const salvas = JSON.parse(localStorage.getItem("categorias"));
        const achada = salvas && Array.isArray(salvas.saida)
            ? salvas.saida.find(c => c && c.nome === dados.categoria)
            : null;

        const dadosMov = {
            tipo: "Saída",
            natureza: (achada && achada.natureza) || "Despesa",
            banco: dados.entrada.banco,
            categoria: dados.categoria,
            valor: dados.entrada.valor,
            data: dados.dataCompra,
            descricao: `${dados.nome} (entrada)`,
            lembreteId: idLembrete,
            lembreteChave: "entrada"
        };

        if (movAntiga) {
            Object.assign(movAntiga, dadosMov);
            idMovEntrada = movAntiga.id;
        } else {
            idMovEntrada = Date.now() + 1;
            movimentacoes.push({ id: idMovEntrada, ...dadosMov });
        }

    } else if (movAntiga) {

        if (!confirm(`A entrada de ${moeda(movAntiga.valor)} já lançada na conta ${movAntiga.banco} será removida. Continuar?`)) return;

        registrarDesfazer(localStorage, "Entrada removida");

        movimentacoes = movimentacoes.filter(m => m.id !== movAntiga.id);
    }

    dados.entrada.movimentacaoId = idMovEntrada;

    const campos = camposDoLembrete(dados);

    if (existente) {

        // mantém id, pagamentos já feitos e avisos personalizados
        Object.assign(existente, campos);

    } else {

        lembretes.push({ id: idLembrete, pagamentos: {}, ...campos });
    }

    btnSalvar.disabled = true;

    if (dados.entrada.lancar || movAntiga) {
        await localStorage.setItem("movimentacoes", JSON.stringify(movimentacoes));
    }

    await salvarLembretes(lembretes);

    btnSalvar.disabled = false;

    guardarPreferencias(dados);

    limparFormulario();
    renderizarLista();

    listaCompras.scrollIntoView({ behavior: "smooth", block: "start" });
});

// ---------------- LISTA ----------------

function renderizarLista() {

    const hoje = hojeISO();

    const compras = carregarLembretes()
        .filter(ehParcelado)
        .map(lembrete => ({ lembrete, resumo: resumoDaCompra(lembrete) }));

    compras.sort((a, b) => {
        if (a.resumo.quitada !== b.resumo.quitada) return a.resumo.quitada ? 1 : -1;
        return (a.resumo.proximaISO || "9999").localeCompare(b.resumo.proximaISO || "9999");
    });

    if (compras.length === 0) {
        listaCompras.innerHTML = `
            <div class="vazio">
                Nenhuma compra parcelada ainda.<br>
                Cadastre a primeira acima: cada parcela aparece no Calendário e nos avisos.
            </div>`;
        return;
    }

    listaCompras.innerHTML = compras.map(({ lembrete, resumo }) => {

        const info = lembrete.parcelamento;
        const percentual = Math.round((resumo.pagas / resumo.total) * 100);

        const subtitulo = [
            info.cartao,
            lembrete.categoria,
            lembrete.banco ? `paga pela conta ${lembrete.banco}` : ""
        ].filter(Boolean).map(escapar).join(" · ");

        const atrasada = resumo.proximaISO && resumo.proximaISO < hoje;

        const linhaProxima = resumo.quitada
            ? ""
            : `<span>Próxima: <strong>${dataBr(resumo.proximaISO)}</strong> (parcela ${rotuloParcela(lembrete, resumo.proximaISO)})${atrasada ? " · atrasada" : ""}</span>
               <span>Falta pagar: <strong>${moeda(resumo.valorRestante)}</strong> · Total: ${moeda(resumo.valorTotal)}</span>`;

        return `
            <article class="compra${resumo.quitada ? " quitada" : ""}">
                <div class="compra-topo">
                    <div class="compra-nome">🛍️ ${escapar(lembrete.titulo)}</div>
                    <div class="compra-acoes">
                        <button type="button" class="compra-editar" data-id="${lembrete.id}" title="Editar" aria-label="Editar">✏️</button>
                        <button type="button" class="compra-excluir" data-id="${lembrete.id}" title="Excluir" aria-label="Excluir">🗑️</button>
                    </div>
                </div>
                <p class="compra-sub">${subtitulo}</p>
                <div class="compra-valores">
                    <span><strong>${resumo.pagas}</strong> de ${resumo.total} pagas</span>
                    <span>${moeda(resumo.valorParcela)} por parcela</span>
                </div>
                <div class="barra">
                    <div class="progresso${resumo.quitada ? " completa" : ""}" style="width:${percentual}%"></div>
                </div>
                <div class="compra-detalhes">
                    ${resumo.entrada > 0 ? `<span>Entrada: <strong>${moeda(resumo.entrada)}</strong>${info.entrada && info.entrada.movimentacaoId != null ? " (paga)" : ""}</span>` : ""}
                    ${linhaProxima}
                    <span>Última parcela: ${dataBr(resumo.ultimaISO)}${info.dataCompra ? ` · comprado em ${dataBr(info.dataCompra)}` : ""}</span>
                </div>
                ${resumo.quitada ? `<p class="compra-quitada">Compra quitada 🎉</p>` : ""}
            </article>`;
    }).join("");

    listaCompras.querySelectorAll(".compra-editar").forEach(botao => {
        botao.addEventListener("click", () => {
            const lembrete = carregarLembretes().find(l => String(l.id) === botao.dataset.id);
            if (lembrete && ehParcelado(lembrete)) iniciarEdicao(lembrete);
        });
    });

    listaCompras.querySelectorAll(".compra-excluir").forEach(botao => {
        botao.addEventListener("click", async () => {

            const lembretes = carregarLembretes();
            const lembrete = lembretes.find(l => String(l.id) === botao.dataset.id);
            if (!lembrete) return;

            const pagas = resumoDaCompra(lembrete).pagas;

            const aviso = pagas > 0
                ? `Excluir "${lembrete.titulo}"? As parcelas que faltam saem do Calendário e dos avisos. Os ${pagas} pagamento(s) já lançados nas suas contas continuam no Histórico.`
                : `Excluir "${lembrete.titulo}"? As parcelas saem do Calendário e dos avisos.`;

            if (!confirm(aviso)) return;

            registrarDesfazer(localStorage, `Compra "${lembrete.titulo}" excluída`);

            await salvarLembretes(lembretes.filter(l => l.id !== lembrete.id));

            if (compraEditandoId === lembrete.id) limparFormulario();

            renderizarLista();
        });
    });
}

// ---------------- INÍCIO ----------------

limparFormulario();
renderizarLista();

// Vindo do Calendário (✏️ numa parcela): abre a compra já em edição
const idParaEditar = new URLSearchParams(window.location.search).get("editar");

if (idParaEditar) {

    const lembrete = carregarLembretes().find(l => String(l.id) === idParaEditar);

    if (lembrete && ehParcelado(lembrete)) iniciarEdicao(lembrete);
}
