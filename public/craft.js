// ==================== ABA: COMIDA & POÇÕES ====================

let comidasCache = null;
let pocoesCache = null;

// Carregar dados ao iniciar
document.addEventListener('DOMContentLoaded', async () => {
    try {
        const [comRes, pocRes] = await Promise.all([
            fetch('http://localhost:3000/craft/comidas'),
            fetch('http://localhost:3000/craft/pocoes')
        ]);
        comidasCache = await comRes.json();
        pocoesCache = await pocRes.json();

        atualizarSelectComida();
        atualizarSelectPocoes();
    } catch (e) {
        console.error("Erro ao carregar receitas:", e);
    }
});

function atualizarSelectComida() {
    if (!comidasCache) return;
    const tipo = document.getElementById("comida-tipo").value;
    const select = document.getElementById("comida-item");

    const filtradas = comidasCache.filter(c => c.id.includes(tipo));

    select.innerHTML = filtradas.map(c =>
        `<option value="${esc(c.id)}">${esc(c.nome)}</option>`
    ).join('');

    // Esconder resultados anteriores
    document.getElementById("comida-receita-container").style.display = "none";
    document.getElementById("comida-resultado-container").style.display = "none";
}

function atualizarSelectPocoes() {
    if (!pocoesCache) return;
    const select = document.getElementById("pocao-item");

    select.innerHTML = pocoesCache.map(p =>
        `<option value="${esc(p.id)}">${esc(p.nome)}</option>`
    ).join('');
}

async function calcularCraft(tipo) {
    const itemId = tipo === 'comida'
        ? document.getElementById("comida-item").value
        : document.getElementById("pocao-item").value;

    const prefixo = tipo === 'comida' ? 'comida' : 'pocoes';
    const qtd = document.getElementById(`${prefixo}-qtd`)?.value || '1';
    const receitaContainer = document.getElementById(`${prefixo}-receita-container`);
    const resultadoContainer = document.getElementById(`${prefixo}-resultado-container`);
    const receitaDiv = document.getElementById(`${prefixo}-receita`);
    const resultadoDiv = document.getElementById(`${prefixo}-resultado`);

    receitaContainer.style.display = "block";
    resultadoContainer.style.display = "block";
    document.getElementById(`${prefixo}-receita-titulo`).textContent = "Carregando...";
    receitaDiv.innerHTML = "<div class='loading'>Buscando preços...<div class='spinner'></div></div>";
    resultadoDiv.innerHTML = "";

    try {
        const res = await fetch(`http://localhost:3000/craft/calcular/${encodeURIComponent(itemId)}?qtd=${encodeURIComponent(qtd)}`);
        const dados = await res.json();

        if (dados.error) {
            receitaDiv.innerHTML = `<p class='erro'>${esc(dados.error)}</p>`;
            return;
        }

        // Montar receita visual
        const ingredientes = dados.receita.map(r => ({
            nome: r.nome,
            quantidade: r.quantidade
        }));

        renderReceita(prefixo, dados.item, dados.item_id, ingredientes, { nome: dados.item });

        // Adaptar dados para renderTabelaLucro
        const dadosAdaptados = {
            ingredientes: dados.receita,
            cidades: dados.cidades.map(c => ({
                ...c,
                ingredientes: c.ingredientes
            }))
        };

        renderTabelaLucro(prefixo, dadosAdaptados);
    } catch (erro) {
        receitaDiv.innerHTML = `<p class='erro'>Erro: ${esc(erro.message)}</p>`;
    }
}
