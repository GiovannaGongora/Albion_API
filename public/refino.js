// ==================== ABA: REFINO ====================

async function calcularRefino() {
    const categoria = document.getElementById("ref-categoria").value;
    const tier = document.getElementById("ref-tier").value;
    const enc = document.getElementById("ref-enc").value;
    const qtd = document.getElementById("ref-qtd").value || '1';
    const receitaContainer = document.getElementById("refino-receita-container");
    const resultadoContainer = document.getElementById("refino-resultado-container");
    const receitaDiv = document.getElementById("refino-receita");
    const resultadoDiv = document.getElementById("refino-resultado");

    receitaContainer.style.display = "block";
    resultadoContainer.style.display = "block";
    document.getElementById("refino-receita-titulo").textContent = "Carregando...";
    receitaDiv.innerHTML = "<div class='loading'>Buscando preços...<div class='spinner'></div></div>";
    resultadoDiv.innerHTML = "";

    try {
        const params = new URLSearchParams({ enc, qtd });
        const res = await fetch(`http://localhost:3000/refino/calcular/${encodeURIComponent(categoria)}/${encodeURIComponent(tier)}?${params}`);
        const dados = await res.json();

        if (dados.error) {
            receitaDiv.innerHTML = `<p class='erro'>${esc(dados.error)}</p>`;
            return;
        }

        const encLabel = dados.encantamento > 0 ? `.${dados.encantamento}` : '';
        const qtdLabel = dados.quantidade > 1 ? ` (${dados.quantidade}x)` : '';
        const subtitulo = `T${dados.tier}${encLabel}${qtdLabel}`;

        renderReceita("refino", dados.resultado.nome, subtitulo, dados.ingredientes, dados.resultado);
        renderTabelaLucro("refino", dados);
    } catch (erro) {
        receitaDiv.innerHTML = `<p class='erro'>Erro: ${esc(erro.message)}</p>`;
    }
}

// ==================== RENDERIZAÇÃO COMPARTILHADA ====================

function renderReceita(prefixo, titulo, subtitulo, ingredientes, resultado) {
    document.getElementById(`${prefixo}-receita-titulo`).textContent = `${titulo} (${subtitulo})`;

    let html = `<div class="receita-formula">`;
    ingredientes.forEach((ing, i) => {
        if (i > 0) html += `<span class="receita-operador">+</span>`;
        html += `<div class="receita-item ingrediente">
            <span class="receita-qtd">${esc(ing.quantidade)}x</span>
            <span class="receita-nome">${esc(ing.nome)}</span>
        </div>`;
    });
    html += `<span class="receita-operador">=</span>`;
    html += `<div class="receita-item resultado-item">
        <span class="receita-qtd">1x</span>
        <span class="receita-nome">${esc(resultado.nome)}</span>
    </div></div>`;

    document.getElementById(`${prefixo}-receita`).innerHTML = html;
}

function renderTabelaLucro(prefixo, dados) {
    const cidades = [...dados.cidades].sort((a, b) => b.lucro - a.lucro);

    // Cards de resumo
    const melhor = cidades.find(c => c.lucro !== 0 && c.preco_resultado > 0) || cidades[0];
    const pior = [...cidades].reverse().find(c => c.lucro !== 0 && c.preco_resultado > 0) || cidades[cidades.length - 1];

    let html = `<div class="resumo-cards">
        <div class="resumo-card melhor">
            <div class="valor">${melhor.lucro > 0 ? '+' : ''}${melhor.lucro.toLocaleString('pt-BR')}</div>
            <div class="rotulo">Melhor: ${esc(melhor.cidade)}</div>
        </div>
        <div class="resumo-card pior">
            <div class="valor">${pior.lucro > 0 ? '+' : ''}${pior.lucro.toLocaleString('pt-BR')}</div>
            <div class="rotulo">Pior: ${esc(pior.cidade)}</div>
        </div>
    </div>`;

    // Montar cabeçalho dinâmico
    const temIngredientes = dados.ingredientes || dados.receita;
    let thIngredientes = '';
    if (temIngredientes) {
        temIngredientes.forEach(ing => {
            const nomeAbreviado = ing.nome.length > 18 ? ing.nome.substring(0, 16) + '...' : ing.nome;
            thIngredientes += `<th>${esc(nomeAbreviado)}</th>`;
        });
    }

    html += `<table><thead><tr>
        <th>Cidade</th>
        ${thIngredientes}
        <th>Custo</th>
        <th>Venda</th>
        <th>Lucro</th>
        <th>Margem</th>
    </tr></thead><tbody>`;

    cidades.forEach(c => {
        const temDados = c.preco_resultado > 0 && c.custo_total > 0;
        const lucroClass = !temDados ? 'sem-dados' : (c.lucro >= 0 ? 'positivo' : 'negativo');

        let tdIngredientes = '';
        if (c.ingredientes) {
            c.ingredientes.forEach(ing => {
                tdIngredientes += `<td>${fp(ing.preco_total || ing.preco_unitario)}</td>`;
            });
        } else {
            // Para refino
            tdIngredientes = `<td>${fp(c.preco_bruto)}</td>`;
            if (c.preco_refinado_anterior !== undefined) {
                tdIngredientes += `<td>${fp(c.preco_refinado_anterior)}</td>`;
            }
        }

        html += `<tr>
            <td>${esc(c.cidade)}</td>
            ${tdIngredientes}
            <td>${fp(c.custo_total)}</td>
            <td>${fp(c.preco_resultado)}</td>
            <td class="${lucroClass}">${temDados ? (c.lucro >= 0 ? '+' : '') + c.lucro.toLocaleString('pt-BR') : '-'}</td>
            <td class="${lucroClass}">${temDados ? esc(c.margem) + '%' : '-'}</td>
        </tr>`;
    });

    html += `</tbody></table>`;
    document.getElementById(`${prefixo}-resultado`).innerHTML = html;
}
