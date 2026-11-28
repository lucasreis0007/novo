// Formatação de valores compartilhada por todas as páginas.
// Arredonda para centavos e evita "-R$ 0,00" (resto de ponto flutuante).
export function moeda(valor) {
    let numero = Math.round((Number(valor) || 0) * 100) / 100;
    if (numero === 0) numero = 0;

    return numero.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}
