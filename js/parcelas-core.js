// ======================================================================
// COMPRAS PARCELADAS — núcleo de cálculo (sem tela, sem Firebase)
//
// Uma compra parcelada é guardada como UM lembrete mensal (o mesmo tipo
// de lembrete do Calendário), com data de início, data de fim e um bloco
// extra chamado "parcelamento". Assim ela já aparece no Calendário, no
// Dashboard, nos Controles e nos avisos (push) sem criar um sistema novo:
//   - marcar a parcela como paga cria a saída na conta, como qualquer lembrete;
//   - depois da última parcela o lembrete deixa de aparecer sozinho.
//
// Este arquivo só faz contas de datas e textos. Não tem imports.
// ======================================================================

function dois(n) {
    return String(n).padStart(2, "0");
}

export function diasNoMes(ano, mes) {
    // mes de 1 a 12
    return new Date(ano, mes, 0).getDate();
}

// Soma meses a um {ano, mes} (mes de 1 a 12)
export function somarMeses(ano, mes, quantidade) {
    const indice = ano * 12 + (mes - 1) + quantidade;
    return { ano: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

// "YYYY-MM-DD" com o dia limitado ao tamanho do mês (dia 31 em abril vira 30)
export function dataEfetiva(ano, mes, dia) {
    return `${ano}-${dois(mes)}-${dois(Math.min(dia, diasNoMes(ano, mes)))}`;
}

function paraAnoMes(mesISO) {
    const [ano, mes] = String(mesISO).split("-").map(Number);
    return { ano, mes };
}

function paraMesISO(ano, mes) {
    return `${ano}-${dois(mes)}`;
}

// ---------------- FATURA ----------------
// Regra do cartão: compra feita ANTES do dia de fechamento entra na fatura
// que fecha neste mês; no dia do fechamento ou depois, entra na fatura do
// mês seguinte. A fatura vence no primeiro "dia de vencimento" depois do
// fechamento (se o vencimento é um dia maior que o fechamento, é no mesmo
// mês; senão, no mês seguinte).
// Devolve o mês do vencimento da 1ª parcela, no formato "YYYY-MM".
export function mesDaPrimeiraParcela(dataCompraISO, diaFechamento, diaVencimento) {

    const [ano, mes, dia] = String(dataCompraISO).split("-").map(Number);

    if (!ano || !mes || !dia) return "";

    const fechamento = Number(diaFechamento);
    const vencimento = Number(diaVencimento);

    if (!(fechamento >= 1 && fechamento <= 31) || !(vencimento >= 1 && vencimento <= 31)) {
        return "";
    }

    const fechamentoEfetivo = Math.min(fechamento, diasNoMes(ano, mes));

    const mesFechamento = dia < fechamentoEfetivo
        ? { ano, mes }
        : somarMeses(ano, mes, 1);

    const mesVencimento = vencimento > fechamento
        ? mesFechamento
        : somarMeses(mesFechamento.ano, mesFechamento.mes, 1);

    return paraMesISO(mesVencimento.ano, mesVencimento.mes);
}

// "YYYY-MM" da última parcela
export function mesDaUltimaParcela(primeiroMesISO, totalParcelas) {

    const { ano, mes } = paraAnoMes(primeiroMesISO);

    if (!ano || !mes || !(totalParcelas >= 1)) return "";

    const fim = somarMeses(ano, mes, Number(totalParcelas) - 1);

    return paraMesISO(fim.ano, fim.mes);
}

// Quantas parcelas cabem entre dois meses (incluindo os dois). 0 se o fim é antes do início.
export function totalAteMes(primeiroMesISO, ultimoMesISO) {

    const a = paraAnoMes(primeiroMesISO);
    const b = paraAnoMes(ultimoMesISO);

    if (!a.ano || !a.mes || !b.ano || !b.mes) return 0;

    const diferenca = (b.ano * 12 + b.mes) - (a.ano * 12 + a.mes) + 1;

    return diferenca > 0 ? diferenca : 0;
}

// ---------------- VALORES ----------------

export function arredondar(n) {
    return Math.round(Number(n || 0) * 100) / 100;
}

// ---------------- LEMBRETE ----------------

export function ehParcelado(lembrete) {
    return Boolean(
        lembrete &&
        lembrete.parcelamento &&
        Number(lembrete.parcelamento.total) > 0
    );
}

// Campos do lembrete que mudam quando a compra é criada ou editada.
// Não mexe em id nem em pagamentos (quem chama preserva).
export function camposDoLembrete(dados) {

    const total = Number(dados.total);
    const diaVencimento = Number(dados.diaVencimento);

    const { ano, mes } = paraAnoMes(dados.primeiroMes);
    const fim = paraAnoMes(mesDaUltimaParcela(dados.primeiroMes, total));

    return {
        titulo: dados.nome,
        valor: arredondar(dados.valorParcela),
        observacao: "",
        recorrente: true,
        banco: dados.banco,
        categoria: dados.categoria,
        diaDoMes: diaVencimento,
        dataInicio: dataEfetiva(ano, mes, diaVencimento),
        dataFim: dataEfetiva(fim.ano, fim.mes, diaVencimento),
        parcelamento: {
            total,
            valorTotal: arredondar(dados.valorTotal),
            dataCompra: dados.dataCompra,
            cartao: dados.cartao || "",
            diaFechamento: Number(dados.diaFechamento),
            diaVencimento,
            primeiroMes: dados.primeiroMes
        }
    };
}

// ---------------- RÓTULOS ----------------

// número da parcela (1..total) que vence na data informada
export function numeroParcela(lembrete, dataISO) {

    if (!ehParcelado(lembrete) || !dataISO) return 0;

    const inicio = paraAnoMes(lembrete.parcelamento.primeiroMes);
    const [ano, mes] = String(dataISO).split("-").map(Number);

    if (!inicio.ano || !ano) return 0;

    const numero = (ano * 12 + mes) - (inicio.ano * 12 + inicio.mes) + 1;

    return Math.min(Math.max(numero, 1), Number(lembrete.parcelamento.total));
}

// "3/10" (ou "" se não for compra parcelada)
export function rotuloParcela(lembrete, dataISO) {

    const numero = numeroParcela(lembrete, dataISO);

    return numero ? `${numero}/${lembrete.parcelamento.total}` : "";
}

// "Tênis (3/10)" — ou só o título, se não for compra parcelada
export function tituloComParcela(lembrete, dataISO) {

    const rotulo = rotuloParcela(lembrete, dataISO);

    return rotulo ? `${lembrete.titulo} (${rotulo})` : lembrete.titulo;
}

// ---------------- RESUMO ----------------

// Situação da compra: quantas parcelas pagas, próxima a vencer, quanto falta
export function resumoDaCompra(lembrete) {

    const info = lembrete.parcelamento;
    const total = Number(info.total);
    const valorParcela = Number(lembrete.valor) || 0;

    const pagamentos = lembrete.pagamentos || {};
    const mesesPagos = Object.keys(pagamentos).filter(m => /^\d{4}-\d{2}$/.test(m)).sort();

    const pagas = Math.min(mesesPagos.length, total);
    const restantes = total - pagas;

    // próxima parcela em aberto: primeiro mês da série que ainda não foi pago
    let proximaISO = "";

    if (restantes > 0) {

        const inicio = paraAnoMes(info.primeiroMes);

        for (let i = 0; i < total; i++) {

            const alvo = somarMeses(inicio.ano, inicio.mes, i);

            if (pagamentos[paraMesISO(alvo.ano, alvo.mes)]) continue;

            proximaISO = dataEfetiva(alvo.ano, alvo.mes, Number(lembrete.diaDoMes));
            break;
        }
    }

    return {
        total,
        pagas,
        restantes,
        valorParcela,
        valorTotal: Number(info.valorTotal) || arredondar(valorParcela * total),
        valorRestante: arredondar(valorParcela * restantes),
        proximaISO,
        ultimaISO: lembrete.dataFim || "",
        quitada: restantes === 0
    };
}

// maior número de parcela já paga (para não deixar reduzir a quantidade abaixo disso)
export function maiorParcelaPaga(lembrete) {

    if (!ehParcelado(lembrete)) return 0;

    const inicio = paraAnoMes(lembrete.parcelamento.primeiroMes);

    let maior = 0;

    Object.keys(lembrete.pagamentos || {}).forEach(chave => {

        if (!/^\d{4}-\d{2}$/.test(chave)) return;

        const [ano, mes] = chave.split("-").map(Number);
        const numero = (ano * 12 + mes) - (inicio.ano * 12 + inicio.mes) + 1;

        if (numero > maior) maior = numero;
    });

    return maior;
}
