// Quando uma página é aberta a partir de um item do Dashboard
// (ex.: historico.html?mov=123), rola até o item e dá um destaque rápido.
// Cada item na página precisa ter o atributo data-... correspondente.
export function destacarItemDaUrl(parametro, atributo) {

    const valor = new URLSearchParams(window.location.search).get(parametro);
    if (!valor) return;

    let tentativas = 0;

    const procurar = () => {

        const alvo = Array.from(document.querySelectorAll(`[${atributo}]`))
            .find(el => el.getAttribute(atributo) === valor);

        if (!alvo) {
            // a lista pode ainda estar sendo montada
            if (++tentativas < 15) setTimeout(procurar, 200);
            return;
        }

        alvo.scrollIntoView({ behavior: "smooth", block: "center" });
        alvo.classList.add("item-destaque");
        setTimeout(() => alvo.classList.remove("item-destaque"), 2400);
    };

    setTimeout(procurar, 150);
}
