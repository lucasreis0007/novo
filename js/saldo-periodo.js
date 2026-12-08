// ---------------- SALDO POR DATA (tela Bancos) ----------------
// Mostra o saldo de uma conta (ou de todas) no fim de um dia escolhido,
// ou o resumo de um período (saldo inicial, entradas, saídas e saldo final).
//
// É SOMENTE LEITURA: não grava nada, não altera nenhuma função do app.
// Usa a mesma regra de saldo que a lista "Suas contas" (bancos.js):
// Entrada e Retirada da reserva somam; todo o resto subtrai.

import { moeda } from "./formatacao.js";
import { protegerPagina, carregarDados } from "./utils.js";

const usuario = await protegerPagina();

const elConta = document.getElementById("sdConta");
const elModo = document.getElementById("sdModo");
const elDia = document.getElementById("sdDia");
const elDe = document.getElementById("sdDe");
const elAte = document.getElementById("sdAte");
const elCampoDia = document.getElementById("sdCampoDia");
const elCamposPeriodo = document.getElementById("sdCamposPeriodo");
const elVer = document.getElementById("sdVer");
const elResultado = document.getElementById("sdResultado");
const elListaBancos = document.getElementById("listaBancos");

const REGEX_DATA = /^\d{4}-\d{2}-\d{2}$/;

// ---------------- FUNÇÕES AUXILIARES ----------------

function hojeISO() {
    const d = new Date();
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function formatarDataBR(iso) {
    const [ano, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${ano}`;
}

function escapar(texto) {
    return String(texto == null ? "" : texto)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function arredondar(valor) {
    return Math.round(valor * 100) / 100;
}

// Efeito de uma movimentação no saldo da conta (mesma regra do bancos.js).
function efeito(mov) {
    const valor = Number(mov.valor) || 0;
    return (mov.tipo === "Entrada" || mov.natureza === "Resgate") ? valor : -valor;
}

// Lançamentos que pertencem às contas escolhidas e têm data válida.
function selecionarMovimentacoes(movimentacoes, nomesContas) {
    let semData = 0;
    const lista = [];

    movimentacoes.forEach(mov => {
        if (!nomesContas.has(mov.banco)) return;
        if (!REGEX_DATA.test(mov.data || "")) { semData++; return; }
        lista.push(mov);
    });

    return { lista, semData };
}

function saldoAteODia(lista, diaISO) {
    let saldo = 0;
    lista.forEach(mov => { if (mov.data <= diaISO) saldo += efeito(mov); });
    return arredondar(saldo);
}

function resumoDoPeriodo(lista, de, ate) {
    let inicial = 0, entradas = 0, saidas = 0;
    const porDia = new Map();

    lista.forEach(mov => {
        const e = efeito(mov);
        if (mov.data < de) { inicial += e; return; }
        if (mov.data > ate) return;
        if (e >= 0) entradas += e; else saidas += -e;
        porDia.set(mov.data, (porDia.get(mov.data) || 0) + e);
    });

    inicial = arredondar(inicial);
    entradas = arredondar(entradas);
    saidas = arredondar(saidas);

    let corrente = inicial;
    const dias = [...porDia.keys()].sort().map(data => {
        const variacao = arredondar(porDia.get(data));
        corrente = arredondar(corrente + variacao);
        return { data, variacao, saldo: corrente };
    });

    return { inicial, entradas, saidas, final: arredondar(inicial + entradas - saidas), dias };
}

// ---------------- LISTA DE CONTAS ----------------

function preencherContas(bancos) {
    const escolhida = elConta.value;

    elConta.innerHTML = '<option value="__todas__">Todas as contas</option>' +
        bancos.map(b => `<option value="${escapar(b.nome)}">${escapar(b.emoji || "")} ${escapar(b.nome)}</option>`).join("");

    if ([...elConta.options].some(o => o.value === escolhida)) elConta.value = escolhida;
}

// Os dados são buscados uma vez e reaproveitados (ver o saldo fica instantâneo).
// Só busca de novo quando uma conta é criada/excluída nesta tela.
let cache = null;
let cacheDesatualizado = true;

async function lerDados() {
    if (cache && !cacheDesatualizado) return cache;

    const dados = await carregarDados(usuario.uid);
    cache = {
        bancos: Array.isArray(dados.bancos) ? dados.bancos : [],
        movimentacoes: Array.isArray(dados.movimentacoes) ? dados.movimentacoes : []
    };
    cacheDesatualizado = false;
    return cache;
}

// ---------------- TELA ----------------

function alternarModo() {
    const periodo = elModo.value === "periodo";
    elCampoDia.classList.toggle("oculto", periodo);
    elCamposPeriodo.classList.toggle("oculto", !periodo);
    elResultado.classList.add("oculto");
}

function classeValor(valor) {
    return valor < 0 ? "sd-negativo" : "sd-positivo";
}

function nomeDoLancamento(mov) {
    return mov.descricao || mov.categoria || mov.natureza || mov.tipo || "Lançamento";
}

function mostrarErro(texto) {
    elResultado.classList.remove("oculto");
    elResultado.innerHTML = `<p class="sd-erro">${escapar(texto)}</p>`;
}

function avisos(semData, ateISO, contaTodas) {
    const itens = [];
    if (ateISO > hojeISO()) itens.push("Inclui lançamentos futuros que já estão cadastrados.");
    if (semData > 0) itens.push(`${semData} lançamento${semData > 1 ? "s" : ""} sem data não entra${semData > 1 ? "m" : ""} nesse cálculo.`);
    if (contaTodas) itens.push("Soma das contas cadastradas.");
    return itens.length ? `<p class="sd-nota">${itens.map(escapar).join(" ")}</p>` : "";
}

async function ver() {
    elVer.disabled = true;
    const textoBotao = elVer.textContent;
    elVer.textContent = "Calculando...";

    try {
        const { bancos, movimentacoes } = await lerDados();
        preencherContas(bancos);

        const todas = elConta.value === "__todas__";
        const nomes = todas ? new Set(bancos.map(b => b.nome)) : new Set([elConta.value]);
        const rotuloConta = todas ? "Todas as contas" : elConta.value;
        const { lista, semData } = selecionarMovimentacoes(movimentacoes, nomes);

        if (elModo.value === "dia") {
            const dia = elDia.value;
            if (!REGEX_DATA.test(dia)) return mostrarErro("Escolha um dia.");

            const saldo = saldoAteODia(lista, dia);
            const doDia = lista.filter(m => m.data === dia);

            elResultado.classList.remove("oculto");
            elResultado.innerHTML = `
                <p class="sd-titulo">Saldo no fim de ${formatarDataBR(dia)}</p>
                <p class="sd-conta">${escapar(rotuloConta)}</p>
                <p class="sd-grande ${classeValor(saldo)}">${moeda(saldo)}</p>
                ${doDia.length ? `
                    <p class="sd-subtitulo">Movimentações do dia (${doDia.length})</p>
                    <ul class="sd-lista">
                        ${doDia.map(m => {
                            const e = efeito(m);
                            return `<li><span>${escapar(nomeDoLancamento(m))}${todas ? ` · ${escapar(m.banco)}` : ""}</span>
                                    <strong class="${classeValor(e)}">${e < 0 ? "−" : "+"} ${moeda(Math.abs(e))}</strong></li>`;
                        }).join("")}
                    </ul>` : `<p class="sd-nota">Nenhuma movimentação nesse dia.</p>`}
                ${avisos(semData, dia, todas)}
            `;
            return;
        }

        const de = elDe.value, ate = elAte.value;
        if (!REGEX_DATA.test(de) || !REGEX_DATA.test(ate)) return mostrarErro("Escolha as duas datas do período.");
        if (de > ate) return mostrarErro("A data inicial não pode ser depois da final.");

        const r = resumoDoPeriodo(lista, de, ate);

        elResultado.classList.remove("oculto");
        elResultado.innerHTML = `
            <p class="sd-titulo">${formatarDataBR(de)} a ${formatarDataBR(ate)}</p>
            <p class="sd-conta">${escapar(rotuloConta)}</p>
            <div class="sd-linhas">
                <div><span>Saldo inicial</span><strong class="${classeValor(r.inicial)}">${moeda(r.inicial)}</strong></div>
                <div><span>Entradas</span><strong class="sd-positivo">+ ${moeda(r.entradas)}</strong></div>
                <div><span>Saídas</span><strong class="sd-negativo">− ${moeda(r.saidas)}</strong></div>
            </div>
            <p class="sd-subtitulo">Saldo final</p>
            <p class="sd-grande ${classeValor(r.final)}">${moeda(r.final)}</p>
            ${r.dias.length ? `
                <p class="sd-subtitulo">Dias com movimentação (${r.dias.length})</p>
                <ul class="sd-lista sd-rolagem">
                    ${r.dias.map(d => `<li><span>${formatarDataBR(d.data)}</span>
                        <span class="${classeValor(d.variacao)}">${d.variacao < 0 ? "−" : "+"} ${moeda(Math.abs(d.variacao))}</span>
                        <strong class="${classeValor(d.saldo)}">${moeda(d.saldo)}</strong></li>`).join("")}
                </ul>` : `<p class="sd-nota">Nenhuma movimentação nesse período.</p>`}
            ${avisos(semData, ate, todas)}
        `;
    } catch (erro) {
        console.error("Erro ao calcular saldo por data:", erro);
        mostrarErro("Não foi possível calcular agora. Tente de novo.");
    } finally {
        elVer.disabled = false;
        elVer.textContent = textoBotao;
    }
}

// ---------------- INÍCIO ----------------

const hoje = hojeISO();
elDia.value = hoje;
elDe.value = hoje.slice(0, 8) + "01";
elAte.value = hoje;

elModo.addEventListener("change", alternarModo);
elVer.addEventListener("click", ver);

// Mantém a lista de contas igual à tela: quando uma conta é criada ou
// excluída em "Suas contas", recarrega as opções (sem gravar nada).
let temporizador = null;
new MutationObserver(() => {
    cacheDesatualizado = true;
    clearTimeout(temporizador);
    temporizador = setTimeout(async () => {
        try { preencherContas((await lerDados()).bancos); } catch (e) { /* ignora */ }
    }, 1500);
}).observe(elListaBancos, { childList: true });

try {
    const { bancos } = await lerDados();
    preencherContas(bancos);

    // Veio do Dashboard (bancos.html?conta=ID): já deixa essa conta selecionada.
    const idDaUrl = new URLSearchParams(window.location.search).get("conta");
    const contaDaUrl = bancos.find(b => String(b.id) === idDaUrl);
    if (contaDaUrl) elConta.value = contaDaUrl.nome;
} catch (erro) {
    console.error("Erro ao carregar contas:", erro);
    preencherContas([]);
}
