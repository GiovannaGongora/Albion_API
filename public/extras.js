// ==================== OURO ====================
async function buscarOuro() {
    const count = document.getElementById("ouro-periodo").value;
    const div = document.getElementById("ouro-resultado");
    div.innerHTML = "<div class='loading'>Buscando cotação...<div class='spinner'></div></div>";

    try {
        const res = await fetch(`http://localhost:3000/ouro/historico?count=${count}`);
        const dados = await res.json();

        if (!dados || dados.length === 0) {
            div.innerHTML = "<p class='aviso'>Sem dados de ouro disponíveis.</p>";
            return;
        }

        const atual = dados[dados.length - 1];
        const menor = dados.reduce((a, b) => a.price < b.price ? a : b);
        const maior = dados.reduce((a, b) => a.price > b.price ? a : b);
        const media = Math.round(dados.reduce((s, d) => s + d.price, 0) / dados.length);

        // Cards de resumo
        let html = `<div class="resumo-cards">
            <div class="resumo-card">
                <div class="valor">${atual.price.toLocaleString('pt-BR')}</div>
                <div class="rotulo">Preço Atual</div>
            </div>
            <div class="resumo-card melhor">
                <div class="valor">${menor.price.toLocaleString('pt-BR')}</div>
                <div class="rotulo">Menor (${formatarData(menor.timestamp)})</div>
            </div>
            <div class="resumo-card pior">
                <div class="valor">${maior.price.toLocaleString('pt-BR')}</div>
                <div class="rotulo">Maior (${formatarData(maior.timestamp)})</div>
            </div>
            <div class="resumo-card">
                <div class="valor">${media.toLocaleString('pt-BR')}</div>
                <div class="rotulo">Média</div>
            </div>
        </div>`;

        // Gráfico simples com barras CSS
        html += renderGraficoBarras(dados.map(d => ({ label: formatarData(d.timestamp), valor: d.price })), 'Prata/Ouro');

        div.innerHTML = html;
    } catch (erro) {
        div.innerHTML = `<p class='erro'>Erro: ${erro.message}</p>`;
    }
}

// ==================== ARBITRAGEM ====================
async function buscarArbitragem() {
    const termo = document.getElementById("arb-termo").value.trim();
    const container = document.getElementById("arb-resultado-container");
    const div = document.getElementById("arb-resultado");

    if (!termo) {
        container.style.display = "block";
        div.innerHTML = "<p class='erro'>Digite um termo para buscar.</p>";
        return;
    }

    container.style.display = "block";
    div.innerHTML = "<div class='loading'>Analisando mercado...<div class='spinner'></div></div>";

    try {
        const res = await fetch(`http://localhost:3000/arbitragem/${encodeURIComponent(termo)}`);
        const dados = await res.json();

        if (!dados.oportunidades || dados.oportunidades.length === 0) {
            div.innerHTML = "<p class='aviso'>Nenhuma oportunidade de arbitragem encontrada para esse termo.</p>";
            return;
        }

        let html = `<table><thead><tr>
            <th>Item</th>
            <th>Comprar em</th>
            <th>Preço Compra</th>
            <th>Vender em</th>
            <th>Preço Venda</th>
            <th>Lucro/un</th>
            <th>Margem</th>
        </tr></thead><tbody>`;

        dados.oportunidades.forEach(op => {
            const cls = parseFloat(op.margem) >= 10 ? 'positivo' : (parseFloat(op.margem) > 0 ? '' : 'negativo');
            html += `<tr>
                <td>${op.item}</td>
                <td><span class="badge-cidade">${op.comprar_em}</span></td>
                <td>${fp(op.preco_compra)}</td>
                <td><span class="badge-cidade destino">${op.vender_em}</span></td>
                <td>${fp(op.preco_venda)}</td>
                <td class="${cls}">+${op.lucro_unitario.toLocaleString('pt-BR')}</td>
                <td class="${cls}">${op.margem}%</td>
            </tr>`;
        });

        html += `</tbody></table>`;
        div.innerHTML = html;
    } catch (erro) {
        div.innerHTML = `<p class='erro'>Erro: ${erro.message}</p>`;
    }
}

// ==================== TRANSPORTE ====================
async function buscarTransporte() {
    const item = document.getElementById("transp-item").value.trim();
    const container = document.getElementById("transp-resultado-container");
    const div = document.getElementById("transp-resultado");
    const filtrosDiv = document.getElementById("filtros-transporte");

    if (!item) {
        container.style.display = "block";
        div.innerHTML = "<p class='erro'>Digite o nome de um item.</p>";
        return;
    }

    container.style.display = "block";
    div.innerHTML = "<div class='loading'>Buscando rotas...<div class='spinner'></div></div>";

    try {
        // Primeiro buscar o item
        const sugestoesRes = await fetch(`http://localhost:3000/buscar-itens/${encodeURIComponent(item)}`);
        const sugestoes = await sugestoesRes.json();

        const itemExato = sugestoes.find(i => normalizarTexto(i.nome) === normalizarTexto(item));

        if (itemExato) {
            // Buscar variações
            const varRes = await fetch(`http://localhost:3000/precos/${encodeURIComponent(itemExato.nome)}`);
            const varDados = await varRes.json();

            if (varDados.variacoes && varDados.variacoes.length > 0) {
                criarFiltrosTransporte(varDados.variacoes);
                calcularTransporte(varDados.variacoes[0].id);
            }
        } else {
            // Mostrar sugestões
            filtrosDiv.innerHTML = "";
            let html = `<div class='sugestoes'><p>Você quis dizer:</p><ul>`;
            sugestoes.slice(0, 8).forEach(s => {
                html += `<li onclick="document.getElementById('transp-item').value='${s.nome}';buscarTransporte()">${s.nome}</li>`;
            });
            html += `</ul></div>`;
            div.innerHTML = html;
        }
    } catch (erro) {
        div.innerHTML = `<p class='erro'>Erro: ${erro.message}</p>`;
    }
}

function criarFiltrosTransporte(variacoes) {
    let html = `
        <div class="filtro-grupo">
            <label for="transp-var">Variação:</label>
            <select id="transp-var" onchange="calcularTransporte(this.value)">`;
    variacoes.forEach(v => {
        const enc = v.encantamento !== '0' ? `.${v.encantamento}` : '';
        html += `<option value="${v.id}">T${v.tier}${enc}</option>`;
    });
    html += `</select></div>
        <div class="filtro-grupo">
            <label for="transp-qtd">Qtd:</label>
            <input type="number" id="transp-qtd" value="1" min="1" max="9999" class="input-qtd" onchange="calcularTransporte(document.getElementById('transp-var').value)">
        </div>`;
    document.getElementById("filtros-transporte").innerHTML = html;
}

async function calcularTransporte(itemId) {
    const div = document.getElementById("transp-resultado");
    const qtd = document.getElementById("transp-qtd")?.value || '1';
    div.innerHTML = "<div class='loading'>Calculando rotas...<div class='spinner'></div></div>";

    try {
        const res = await fetch(`http://localhost:3000/transporte/${encodeURIComponent(itemId)}?qtd=${qtd}`);
        const dados = await res.json();

        document.getElementById("transp-titulo").textContent = `${dados.item} — ${dados.quantidade}x unidades`;

        const rotasLucrativas = dados.rotas.filter(r => r.lucro_total > 0);

        if (rotasLucrativas.length === 0) {
            div.innerHTML = "<p class='aviso'>Nenhuma rota lucrativa encontrada.</p>";
            return;
        }

        let html = `<table><thead><tr>
            <th>Origem</th>
            <th>Destino</th>
            <th>Preço Compra</th>
            <th>Preço Venda</th>
            <th>Lucro Total</th>
            <th>Margem</th>
        </tr></thead><tbody>`;

        rotasLucrativas.forEach(r => {
            const cls = parseFloat(r.margem) >= 10 ? 'positivo' : '';
            html += `<tr>
                <td><span class="badge-cidade">${r.origem}</span></td>
                <td><span class="badge-cidade destino">${r.destino}</span></td>
                <td>${fp(r.preco_compra)}</td>
                <td>${fp(r.preco_venda)}</td>
                <td class="${cls}">+${r.lucro_total.toLocaleString('pt-BR')}</td>
                <td class="${cls}">${r.margem}%</td>
            </tr>`;
        });

        html += `</tbody></table>`;
        div.innerHTML = html;
    } catch (erro) {
        div.innerHTML = `<p class='erro'>Erro: ${erro.message}</p>`;
    }
}

// ==================== COMPARADOR DE REFINO ====================
async function compararRefino() {
    const categoria = document.getElementById("comp-categoria").value;
    const enc = document.getElementById("comp-enc").value;
    const container = document.getElementById("comparador-resultado-container");
    const div = document.getElementById("comparador-resultado");

    container.style.display = "block";
    div.innerHTML = "<div class='loading'>Comparando todos os tiers...<div class='spinner'></div></div>";

    try {
        const res = await fetch(`http://localhost:3000/refino/comparar/${categoria}?enc=${enc}`);
        const dados = await res.json();

        // Resumo com cards
        const melhorGeral = dados.tiers.reduce((a, b) => a.melhor_lucro > b.melhor_lucro ? a : b);

        let html = `<div class="resumo-cards">
            <div class="resumo-card melhor">
                <div class="valor">${melhorGeral.label}</div>
                <div class="rotulo">Tier mais lucrativo</div>
            </div>
            <div class="resumo-card melhor">
                <div class="valor">${melhorGeral.melhor_cidade}</div>
                <div class="rotulo">Melhor cidade</div>
            </div>
            <div class="resumo-card ${melhorGeral.melhor_lucro >= 0 ? 'melhor' : 'pior'}">
                <div class="valor">${melhorGeral.melhor_lucro >= 0 ? '+' : ''}${melhorGeral.melhor_lucro.toLocaleString('pt-BR')}</div>
                <div class="rotulo">Lucro máximo/un</div>
            </div>
        </div>`;

        // Tabela com todos os tiers
        const cidades = ["Caerleon", "Bridgewatch", "Fort Sterling", "Lymhurst", "Martlock", "Thetford"];

        html += `<div style="overflow-x:auto"><table><thead><tr>
            <th>Tier</th><th>Item</th>`;
        cidades.forEach(c => { html += `<th>${c.split(' ')[0]}</th>`; });
        html += `<th>Melhor</th></tr></thead><tbody>`;

        dados.tiers.forEach(t => {
            html += `<tr><td><strong>${t.label}</strong></td><td>${t.item}</td>`;
            t.cidades.forEach(c => {
                const cls = c.lucro > 0 ? 'positivo' : (c.lucro < 0 ? 'negativo' : 'sem-dados');
                html += `<td class="${cls}">${c.lucro !== 0 ? (c.lucro > 0 ? '+' : '') + c.lucro.toLocaleString('pt-BR') : '-'}</td>`;
            });
            const melhorCls = t.melhor_lucro >= 0 ? 'positivo' : 'negativo';
            html += `<td class="${melhorCls}"><strong>${t.melhor_cidade}</strong></td></tr>`;
        });

        html += `</tbody></table></div>`;
        div.innerHTML = html;
    } catch (erro) {
        div.innerHTML = `<p class='erro'>Erro: ${erro.message}</p>`;
    }
}

// ==================== UTILITÁRIOS ====================

function formatarData(timestamp) {
    const d = new Date(timestamp);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function renderGraficoBarras(dados, label) {
    if (dados.length === 0) return '';

    const max = Math.max(...dados.map(d => d.valor));
    const min = Math.min(...dados.map(d => d.valor));

    // Pegar até 30 pontos para não ficar muito cheio
    const step = Math.max(1, Math.floor(dados.length / 30));
    const pontos = dados.filter((_, i) => i % step === 0 || i === dados.length - 1);

    let html = `<div class="grafico-container"><div class="grafico-label">${label}</div><div class="grafico-barras">`;

    pontos.forEach(p => {
        const pct = max > min ? ((p.valor - min) / (max - min)) * 100 : 50;
        const altura = Math.max(5, pct);
        html += `<div class="grafico-barra-wrapper" title="${p.label}: ${p.valor.toLocaleString('pt-BR')}">
            <div class="grafico-barra" style="height:${altura}%"></div>
        </div>`;
    });

    html += `</div><div class="grafico-eixo">
        <span>${min.toLocaleString('pt-BR')}</span>
        <span>${max.toLocaleString('pt-BR')}</span>
    </div></div>`;

    return html;
}
