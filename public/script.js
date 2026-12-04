// ==================== NAVEGAÇÃO POR ABAS ====================
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.tab').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.aba-conteudo').forEach(el => el.classList.remove('ativo'));
            document.querySelectorAll('.tab').forEach(el => el.classList.remove('ativo'));
            const aba = btn.dataset.aba;
            document.getElementById(`aba-${aba}`).classList.add('ativo');
            btn.classList.add('ativo');

            // Carregar ouro automaticamente ao abrir a aba
            if (aba === 'ouro') buscarOuro();
        });
    });
});

// ==================== SERVIDOR REGIONAL ====================
async function trocarServidor(regiao) {
    try {
        await fetch(`http://localhost:3000/servidor/${encodeURIComponent(regiao)}`, { method: 'POST' });
    } catch (e) {
        console.error("Erro ao trocar servidor:", e);
    }
}

// ==================== ABA: PREÇOS ====================
let dadosPrecos = null;

async function buscarPrecos() {
    const item = document.getElementById("item").value.trim();
    const container = document.getElementById("resultado-precos-container");
    const resultadoDiv = document.getElementById("resultado-precos");
    const filtrosDiv = document.getElementById("filtros-precos");

    if (!item) {
        container.style.display = "block";
        document.getElementById("titulo-precos").textContent = "";
        resultadoDiv.innerHTML = "<p class='erro'>Por favor, digite o nome de um item.</p>";
        return;
    }

    container.style.display = "block";
    document.getElementById("titulo-precos").textContent = "";
    resultadoDiv.innerHTML = "<div class='loading'>Buscando preços...<div class='spinner'></div></div>";
    filtrosDiv.innerHTML = "";

    try {
        const sugestoesRes = await fetch(`http://localhost:3000/buscar-itens/${encodeURIComponent(item)}`);
        const sugestoes = await sugestoesRes.json();

        const itemExato = sugestoes.find(i =>
            normalizarTexto(i.nome) === normalizarTexto(item)
        );

        if (itemExato) {
            const precosRes = await fetch(`http://localhost:3000/precos/${encodeURIComponent(itemExato.nome)}`);
            const dados = await precosRes.json();

            if (dados.variacoes && dados.variacoes.length > 0) {
                criarFiltrosPrecos(dados.variacoes);
                buscarPrecoPorId(dados.variacoes[0].id);
            }
        } else {
            mostrarSugestoes(sugestoes, item);
        }
    } catch (erro) {
        resultadoDiv.innerHTML = `<div class='erro'>Erro na conexão: ${esc(erro.message)}</div>`;
    }
}

function criarFiltrosPrecos(variacoes) {
    let html = `
        <div class="filtro-grupo">
            <label for="variacao">Tier / Encantamento:</label>
            <select id="variacao" onchange="buscarPrecoPorId(this.value)">
    `;
    variacoes.forEach(v => {
        const enc = v.encantamento !== '0' ? `.${v.encantamento}` : '';
        html += `<option value="${esc(v.id)}">T${esc(v.tier)}${esc(enc)}</option>`;
    });
    html += `</select></div>
        <div class="filtro-grupo">
            <label for="qualidade">Qualidade:</label>
            <select id="qualidade" onchange="aplicarFiltrosPrecos()">
                <option value="all">Todas</option>
                <option value="1">Normal</option>
                <option value="2">Bom</option>
                <option value="3">Excelente</option>
                <option value="4">Obra-Prima</option>
                <option value="5">Legendário</option>
            </select>
        </div>`;
    document.getElementById("filtros-precos").innerHTML = html;
}

async function buscarPrecoPorId(itemId) {
    const resultadoDiv = document.getElementById("resultado-precos");
    resultadoDiv.innerHTML = "<div class='loading'>Buscando preços...<div class='spinner'></div></div>";

    try {
        const res = await fetch(`http://localhost:3000/precos-por-id/${encodeURIComponent(itemId)}`);
        dadosPrecos = await res.json();
        aplicarFiltrosPrecos();
    } catch (erro) {
        resultadoDiv.innerHTML = `<p class='erro'>Erro: ${esc(erro.message)}</p>`;
    }
}

function aplicarFiltrosPrecos() {
    if (!dadosPrecos || !dadosPrecos.precos) return;

    const qualSelect = document.getElementById("qualidade");
    const qual = qualSelect ? qualSelect.value : 'all';

    const dados = qual === 'all'
        ? dadosPrecos.precos
        : dadosPrecos.precos.filter(i => String(i.qualidade) === qual);

    const enc = dadosPrecos.encantamento !== '0' ? `.${dadosPrecos.encantamento}` : '';
    document.getElementById("titulo-precos").textContent =
        `${dadosPrecos.item} — T${dadosPrecos.tier}${enc}`;

    // Agrupar por cidade
    const porCidade = {};
    dados.forEach(item => {
        if (!item.cidade) return;
        if (!porCidade[item.cidade]) {
            porCidade[item.cidade] = {
                sell_min: item.preco_minimo_venda || 0,
                sell_max: item.preco_maximo_venda || 0,
                buy_min: item.preco_minimo_compra || 0,
                buy_max: item.preco_maximo_compra || 0,
            };
        } else {
            const d = porCidade[item.cidade];
            d.sell_min = Math.min(d.sell_min, item.preco_minimo_venda || Infinity);
            d.sell_max = Math.max(d.sell_max, item.preco_maximo_venda || 0);
            d.buy_min = Math.max(d.buy_min, item.preco_minimo_compra || 0);
            d.buy_max = Math.max(d.buy_max, item.preco_maximo_compra || 0);
        }
    });

    let html = `<table><thead><tr>
        <th>Cidade</th><th>Venda Mín</th><th>Venda Máx</th>
        <th>Compra Mín</th><th>Compra Máx</th><th>Margem</th>
    </tr></thead><tbody>`;

    const entries = Object.entries(porCidade);
    if (entries.length === 0) {
        html += `<tr><td colspan="6" class="sem-dados" style="text-align:center;padding:20px">Sem dados</td></tr>`;
    } else {
        for (const [cidade, d] of entries) {
            const margem = calcularMargem(d.buy_max, d.sell_min);
            const cls = margem === '-' ? 'sem-dados' : (margem.includes('-') ? 'negativo' : 'positivo');
            html += `<tr>
                <td>${esc(cidade)}</td>
                <td>${fp(d.sell_min)}</td><td>${fp(d.sell_max)}</td>
                <td>${fp(d.buy_min)}</td><td>${fp(d.buy_max)}</td>
                <td class="${cls}">${margem}</td>
            </tr>`;
        }
    }

    html += `</tbody></table>`;
    document.getElementById("resultado-precos").innerHTML = html;
}

function mostrarSugestoes(sugestoes, termo) {
    const div = document.getElementById("resultado-precos");
    document.getElementById("filtros-precos").innerHTML = "";
    document.getElementById("titulo-precos").textContent = "";

    if (sugestoes.length === 0) {
        div.innerHTML = `<p class='aviso'>Nenhum item encontrado para "${esc(termo)}"</p>`;
        return;
    }

    renderSugestoes(div, sugestoes, "item", buscarPrecos);
}

// ==================== UTILIDADES ====================

// Escapa texto antes de inserir com innerHTML. Usar em todo dado que vem da API externa,
// do usuário ou de mensagens de erro, para evitar XSS.
function esc(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
}

// Monta a lista "Você quis dizer" sem onclick inline: o nome vai num data-attribute
// (escapado) e o clique é tratado por addEventListener. Antes, nomes com aspas
// (ex: Entrega: "O Pacote") quebravam o HTML e abriam espaço para injeção.
function renderSugestoes(div, sugestoes, inputId, aoEscolher) {
    let html = `<div class='sugestoes'><p>Você quis dizer:</p><ul>`;
    sugestoes.forEach(s => {
        html += `<li data-nome="${esc(s.nome)}">${esc(s.nome)}</li>`;
    });
    html += `</ul></div>`;
    div.innerHTML = html;
    div.querySelectorAll("li[data-nome]").forEach(li => {
        li.addEventListener("click", () => {
            document.getElementById(inputId).value = li.dataset.nome;
            aoEscolher();
        });
    });
}
function normalizarTexto(t) {
    return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function fp(p) {
    return p > 0 ? p.toLocaleString('pt-BR') : '<span class="sem-dados">-</span>';
}

function fpSinal(p) {
    if (p === 0) return '<span class="sem-dados">-</span>';
    const sinal = p > 0 ? '+' : '';
    return sinal + Math.abs(p).toLocaleString('pt-BR') * (p < 0 ? -1 : 1);
}

function calcularMargem(buyMax, sellMin) {
    if (buyMax <= 0 || sellMin <= 0) return '-';
    return ((buyMax - sellMin) / sellMin * 100).toFixed(2) + '%';
}
